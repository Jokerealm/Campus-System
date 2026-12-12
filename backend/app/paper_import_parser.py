"""Read teacher-supplied material locally. All returned fields are draft suggestions."""
from __future__ import annotations

from contextlib import closing
from dataclasses import dataclass, field
from io import BytesIO
import math
from pathlib import Path, PurePosixPath
import re
import subprocess
from tempfile import TemporaryDirectory
import time
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

from lxml import etree
from PIL import Image, ImageOps
import pypdfium2 as pdfium

from app import paper_layout, paper_parts, paper_sheet_word, photo_recognition
from campus_p2.p1_input import word_cutter as cutter

MAX_BYTES = 20 * 1024 * 1024
MAX_PAGES = 80
MAX_TEXT = 300_000
_IMAGE = {".jpg": "JPEG", ".jpeg": "JPEG", ".png": "PNG", ".webp": "WEBP"}
_NS = cutter.NS
_W = "{" + _NS["w"] + "}"
_WIDTH = str.maketrans("０１２３４５６７８９ＡＢＣＤ．＿", "0123456789ABCD._")


def _xml(data):
    # No DTD, entity expansion, remote packages, XInclude or Word field execution.
    tree = etree.fromstring(data, parser=etree.XMLParser(
        resolve_entities=False, no_network=True, load_dtd=False, remove_comments=True, remove_pis=True))
    if tree.getroottree().docinfo.doctype:
        raise ValueError("Word 文件不可使用外部文档声明。")
    return tree


def _word(raw):
    with ZipFile(BytesIO(raw)) as archive:
        files = archive.infolist()
        if len(files) > 2000 or sum(f.file_size for f in files) > 80 * 1024**2:
            raise ValueError("Word 文件展开后过大，请压缩图片或拆分文档。")
        seen = set()
        for f in files:
            path = PurePosixPath(f.filename.replace("\\", "/").lower())
            if (path in seen or path.is_absolute() or ".." in path.parts or f.flag_bits & 1
                    or f.compress_type not in (ZIP_DEFLATED, ZIP_STORED)
                    or "vbaproject" in path.name or "activex" in path.parts):
                raise ValueError("请使用无宏、未加密的标准 DOCX 文件。")
            seen.add(path)

        def read(name, limit):
            if archive.getinfo(name).file_size > limit:
                raise ValueError("Word 文件内容过大，请拆分后上传。")
            return _xml(archive.read(name))

        types = read("[Content_Types].xml", 512_000)
        if any("macroenabled" in t.get("ContentType", "").lower() for t in types):
            raise ValueError("请将含宏的 Word 文档另存为普通 DOCX。")
        root = read("word/document.xml", 12 * 1024**2)
        body = root.find("w:body", _NS)
        if body is None:
            raise ValueError("Word 文件缺少正文。")
        pages = 1 + max(len(body.findall(".//w:lastRenderedPageBreak", _NS)),
                        len(body.findall('.//w:br[@w:type="page"]', _NS)),
                        sum(b.get(_W+"val") not in {"false", "0", "off"} for b in body.iter(_W+"pageBreakBefore")))
        if "docProps/app.xml" in archive.namelist():
            count = read("docProps/app.xml", 512_000).findtext("{*}Pages", "")
            if re.fullmatch(r"[0-9]{1,4}", count):
                pages = max(pages, int(count))
        if pages > MAX_PAGES:
            raise ValueError(f"Word 请控制在 {MAX_PAGES} 页以内。")
        # Remove field instructions before rendering. Only cached visible text is used.
        for node in body.iter(_W+"instrText", _W+"del"):
            node.getparent().remove(node)
        return body, pages


def _text(data):
    if len(data) > MAX_TEXT * 4:
        raise ValueError("答案文本过大，请拆分后上传。")
    encodings = ("utf-16",) if data.startswith((b"\xff\xfe", b"\xfe\xff")) else ("utf-8-sig", "gb18030")
    for encoding in encodings:
        try:
            value = data.decode(encoding)
        except UnicodeError:
            continue
        if not re.search(r"[\x00-\x08\x0b\x0e-\x1f]", value):
            return value
    raise ValueError("答案 TXT 请使用 UTF-8 或 GB 编码的纯文本。")


def _picture(data, suffix):
    with Image.open(BytesIO(data), formats=[_IMAGE[suffix]]) as source:
        if source.width * source.height > 50_000_000 or getattr(source, "is_animated", False):
            raise ValueError("请使用不超过 5000 万像素的静态图片。")
        source.thumbnail((2400, 2400), Image.Resampling.LANCZOS)
        image = ImageOps.exif_transpose(source)
        if image.has_transparency_data:
            rgba = image.convert("RGBA")
            image = Image.new("RGB", image.size, "white")
            image.paste(rgba, mask=rgba.getchannel("A"))
        return image.convert("RGB")


def _pdf(raw, ocr=None):
    from app.scan_grading import _PDF_LOCK

    if not raw.startswith(b"%PDF-"):
        raise ValueError("PDF 文件头无效，请重新导出。")
    with _PDF_LOCK:
        document = pdfium.PdfDocument(raw)
    try:
        with _PDF_LOCK:
            count = len(document)
            if not 1 <= count <= MAX_PAGES:
                raise ValueError(f"PDF 须包含 1 至 {MAX_PAGES} 页。")
        sections = []
        for index in range(count):
            image = None
            with _PDF_LOCK, closing(document[index]) as page:
                size = page.get_size()
                if not all(0 < s < 100000 for s in size):
                    raise ValueError("PDF 页面尺寸无效，请重新导出。")
                if not ocr:
                    continue
                with closing(page.get_textpage()) as textpage:
                    if textpage.count_chars() > 60_000:
                        raise ValueError("单页文字过多，请拆分 PDF。")
                    text = textpage.get_text_bounded().strip()
                # A scanned sheet can still have a page counter in its text layer.
                if (not text or re.fullmatch(r"(?:第\s*)?\d+\s*(?:页|/\s*\d+)?", text)) and ocr.ready():
                    with closing(page.render(scale=2400/max(size))) as bitmap:
                        image = bitmap.to_pil().convert("RGB").copy()
            # Local OCR may be slow. Never hold PDFium's process-wide lock here.
            if image is not None:
                text = ocr.read(image)
            sections.append(text)
            if sum(map(len, sections)) > MAX_TEXT:
                raise ValueError("PDF 文字过多，请拆分后导入。")
        return "\n".join(sections), count
    finally:
        with _PDF_LOCK:
            document.close()


@dataclass
class _OCR:
    warnings: list[str]
    deadline: float = field(default_factory=lambda: time.monotonic()+25)
    remaining: int = 16

    def ready(self):
        if self.remaining > 0 and time.monotonic() < self.deadline:
            return True
        if self.remaining >= 0:
            self.warnings.append("扫描页较多或识别超时，未识别的页面已保留原件，请手动补充。")
            self.remaining = -1
        return False

    def read(self, image):
        if not self.ready():
            return ""
        self.remaining -= 1
        try:
            with TemporaryDirectory() as temp:
                path = Path(temp) / "page.png"
                image.save(path)
                text = photo_recognition.read_photo_text(path)
        except (OSError, subprocess.SubprocessError):
            text = ""
            self.remaining = -1
        if not text:
            self.warnings.append("本地 OCR 不可用或未识别出文字，已保留原件，请手动补充。")
        else:
            self.warnings.append("部分文字来自本地 OCR，请对照原件核对题号、公式、分值和答案。")
        return text


def _read(name, data, ocr=None):
    suffix = Path(name).suffix.lower()
    if not data or len(data) > MAX_BYTES:
        raise ValueError("请上传非空且不超过 20 MB 的文件。")
    if suffix not in {".docx", ".pdf", ".txt", *_IMAGE}:
        raise ValueError("请使用 DOCX、PDF、JPG、PNG 或 WebP，参考答案也可使用 TXT。")
    try:
        if suffix == ".docx":
            body, pages = _word(data)
            text = _word_text(body, ocr.warnings) if ocr else ""
        elif suffix == ".pdf":
            text, pages = _pdf(data, ocr)
        elif suffix == ".txt":
            text, pages = _text(data), 1
        else:
            picture = _picture(data, suffix)
            text, pages = ocr.read(picture) if ocr else "", 1
    except ValueError as exc:
        if str(exc) and "\u4e00" <= str(exc)[0] <= "\u9fff":
            raise
        raise ValueError("文件内容有误，请使用未加密的原件重新上传。") from exc
    except Exception as exc:
        raise ValueError("无法读取文件，请检查格式、扩展名及文件是否损坏或加密。") from exc
    if len(text) > MAX_TEXT:
        raise ValueError("文件文字过多，请拆分后上传。")
    return text.strip(), pages


def validate(name: str, data: bytes) -> str:
    """Validate actual file content without invoking OCR or running Word."""
    _read(name, data)
    return Path(name).suffix.lower()


_NUMBER = r"(?:100|[0-9]{1,2})"
_Q = re.compile(rf"^(?:第\s*({_NUMBER})\s*题\s*[：:.、]?|({_NUMBER})\s*(?:[、:：)）]|[.·](?!\d)|(?=[(（]\s*\d+(?:\.\d+)?\s*分)))\s*(.*)$")
_TYPE = (r"(?:单项选择题?|多项选择题?|听力选择题|单选题?|多选题?|选择题|完形填空|填空题|解答题|计算题|应用题|"
         r"证明题|作图题|实验探究题|探究题|实验评价题|综合题|实验分析题?|数据分析题?|材料分析题?|资料分析题|"
         r"阅读理解|现代文阅读|文言文阅读|写作题?|作文题?|续写题|书面表达|简答题|论述题|论证题|判断题|辨析题|"
         r"情境题|鉴赏题|修改题|排序题|推断题|探究设计|口语任务|议题表达)")
_HEADING = re.compile(rf"^(?:第?[一二三四五六七八九十]+[、.部分题\s]+)?({_TYPE})(?=$|[（(：:，,。\s])")
_SCORE = r"(\d{1,3}(?:\.\d{1,2})?)\s*分(?!钟|别|子|数|之)"
_PREFIX = re.compile(rf"^(?:({_TYPE})\s*)?(?:[（(\[【]\s*(?:本题(?:满分)?\s*)?{_SCORE}\s*[）)\]】])\s*")
_WRITING = re.compile(r"_{2,}|﹍{2,}|─{2,}|—{3,}")
_SEP = r"[\s.\[\]（）()□○◯〇☐]"
_BUBBLES = re.compile(rf"A{_SEP}+B{_SEP}+C{_SEP}+D", re.I)
_KEY_HEAD = re.compile(r"^(?:参考)?答案(?:与试题解析|及解析|与解析|解析|与给分细则|及评分标准|及详解)?\s*[:：]?$|^试题解析$")
_MARKER = re.compile(r"(?:【(?:参考答案|正确答案|答案)】|(?:参考答案|正确答案|答案)\s*[:：]|^参考答案\s+)\s*", re.M)
_NOTE = re.compile(r"(?:【(?:解析|分析|详解|解答|答案解析)】|(?:^|\s)(?:答案解析|解析|分析|详解)[：:\s]+)", re.M)
_GUIDANCE = re.compile(r"^(?:给分要点|给分细则|评分标准|评分细则|评分要点)[\s:：]*", re.M)
_KEY_END = re.compile(r"^(?:给分要点|给分细则|评分标准|评分细则|评分要点|听力朗读稿|【点评】|声明：)", re.M)


def _table_rows(table):
    """Turn common horizontal and vertical Word forms into numbered lines.

    Retain empty cells so the next student's blank or key cannot shift left.
    """
    matrix = []
    for row in table.findall("w:tr", _NS):
        matrix.append([" ".join(cutter._render_element(p).text.strip()
                                for p in cell.findall("w:p", _NS)).strip()
                       for cell in row.findall("w:tc", _NS)])
    if not matrix:
        return
    if matrix[0] and _GUIDANCE.fullmatch(matrix[0][0]):
        criteria = [f"{r[0]}（{r[1].removesuffix('分')} 分）" for r in matrix[1:] if len(r) == 2 and r[0] and r[1]]
        yield "给分要点 " + "；".join(criteria)
        return
    if matrix[0] and all(_Q.match(cell) for cell in matrix[0]):
        for column in zip(*matrix):
            yield " ".join(column)
        return
    if not any(any(row) for row in matrix) or (len(matrix[0]) == 21 and not any(matrix[0][:-1])):
        if len(matrix[0]) >= 15:
            shape = "作文格" if len(matrix[0]) == 21 else "方格"
        else:
            shape = "横线" if table.find("w:tblPr/w:tblBorders/w:insideH", _NS) is not None else "空白"
        yield f"〔{shape}{len(matrix)}行〕"
        return
    label = r"题号|题目编号|题序|序号|编号"
    width = len(matrix[0])
    if width and re.fullmatch(label, matrix[0][0]) and width > 1:
        if all(re.fullmatch(_NUMBER, x) for x in matrix[0][1:]):
            # Horizontal headers. Transpose only well-aligned rows.
            matrix = list(map(list, zip(*(row for row in matrix if len(row) == width))))
        headers = matrix[0]
        for row in matrix[1:]:
            if not row or not re.fullmatch(_NUMBER, row[0]):
                continue
            fields, points, kind, key, note, rubric = [], "", "", "", "", ""
            for name, value in zip(headers[1:], row[1:]):
                if re.fullmatch("分值|满分|分数", name) and re.fullmatch(r"\d+(?:\.\d+)?分?", value):
                    points = "（"+value.removesuffix("分")+"分）"
                elif name == "题型":
                    kind = value
                elif name in {"答案", "参考答案", "正确答案"} and value and not _BUBBLES.search(value):
                    key = " 【答案】"+value
                elif name in {"解析", "详解", "分析"}:
                    note = " 【解析】"+value
                elif _GUIDANCE.fullmatch(name) and value:
                    rubric = "\n给分要点 "+value
                elif name in {"A", "B", "C", "D"}:
                    fields.append(name+". "+value)
                else:
                    fields.append(value)
            yield row[0]+". "+kind+points+" "+" ".join(fields)+key+note+rubric
        return
    for row in matrix:
        if not row:
            continue
        if re.fullmatch(_NUMBER, row[0]) and len(row) > 1:
            row[0] += "."
        yield "\t".join(row)


def _word_text(body, warnings):
    # Reuse P1's OOXML runs, symbols, scripts and OMML formula conversion.
    # We read in memory instead of unpacking any uploaded paths or image assets.
    lines = []
    serial = 0
    for node in body:
        if node.tag == _W+"tbl":
            # A two-up Word sheet nests a complete logical page in each outer
            # cell. Preserve paragraph/table order without changing other forms.
            caption = node.find("w:tblPr/w:tblCaption", _NS)
            if body.tag == _W+"body" and caption is not None and caption.get(_W+"val") == paper_sheet_word.SPREAD_CAPTION:
                lines.extend(_word_text(cell, warnings) for cell in node.findall("w:tr/w:tc", _NS))
            else:
                lines.extend(_table_rows(node))
        elif node.tag == _W+"p":
            text = cutter._render_element(node).text.strip()
            if not text:
                continue
            if (node.find("w:pPr/w:numPr/w:ilvl[@w:val='0']", _NS) is not None or
                    node.find("w:pPr/w:pStyle[@w:val='ListNumber']", _NS) is not None):
                if not _Q.match(text):
                    serial += 1
                    text = f"{serial}. {text}"
                    warnings.append("检测到 Word 自动编号，请核对题号和顺序。")
            lines.append(text)
    text = "\n".join(lines)
    if "[图" in text:
        warnings.append("Word 中的图片和图形请对照原件核对。")
    return text


def _score(value):
    return float(value) if value and 0 < float(value) <= 100 else None


def _numbered(text, role, warnings):
    """Yield the original number, its lines, type and maximum. Never renumber gaps."""
    result, lines = {}, []
    section, rate = "", None
    number = None
    for raw in text.splitlines():
        line = " ".join(raw.translate(_WIDTH).split())
        if not line or re.fullmatch(r"第\s*\d+\s*页.*", line):
            continue
        if re.match(r"^(?:第\s*)?(?:10[1-9]|1[1-9]\d|[2-9]\d\d)\s*(?:题|[.、](?!\d))", line):
            warnings.append(f"{role}含有超过 100 的题号，请拆分后核对。")
            number = None
            continue
        if head := _HEADING.match(line):
            section, number = head[1], None
            if per := re.search(r"(?:每小?题|每个小题)\s*"+_SCORE, line):
                rate = _score(per[1])
            else:
                rate = None
            continue
        match = _Q.match(line)
        if match:
            n = int(match[1] or match[2])
            if not 1 <= n <= 100:
                number = None
                continue
            if n in result:
                if role == "答题卡" and "续" in match[3][:20]:
                    number, lines = n, result[n][0]
                    continue
                if role != "答题卡":
                    warnings.append(f"{role}有重复题号，请核对重复处的题目和答案。")
                if role == "答案":
                    result[n] = ([], "", None)
                number = None
                continue
            number = n
            first = match[3]
            kind, points = section, rate
            if prefix := _PREFIX.match(first):
                kind, points = prefix[1] or kind, _score(prefix[2])
                first = first[prefix.end():]
            else:
                task = _HEADING.match(first)
                if role == "答题卡" or (role == "答案" and task) or first.startswith("本题"):
                    score = re.search(_SCORE, first[:55])
                else:
                    score = re.search(r"[（(]\s*"+_SCORE+r"\s*[）)]$", first)
                if score:
                    points = _score(score[1])
                if task:
                    kind = task[1]
                    if role == "试卷":
                        first = first[task.end():].lstrip("：: ")
            lines = [first]
            result[number] = (lines, kind, points)
        elif number is not None:
            lines.append(line)
    return {n: ("\n".join(lines).strip(), kind, points) for n, (lines, kind, points) in result.items()}


def _answers(text):
    """Expand explicit compact keys (e.g. 1.A 2.B or 1-4 ACBD) without guessing offsets."""
    out = []
    for line in text.translate(_WIDTH).splitlines():
        line = line.strip()
        if span := re.fullmatch(r"(\d{1,3})\s*[-—~～至]\s*(\d{1,3})\s*[:：.]?\s*([A-Da-d\s]+)", line):
            start, end = int(span[1]), int(span[2])
            values = "".join(span[3].split())
            if len(values) == end-start+1 and 1 <= start <= end <= 100:
                out.extend(f"{start+i}. {v.upper()}" for i, v in enumerate(values))
            continue
        compact = re.sub(r"[，,;；、]+(?=\s*\d+[.：:、])", " ", line)
        pairs = re.findall(r"(\d{1,3})(?:\s*[.、:：)）]\s*|\s+)([A-Da-d]{1,4})(?=\s|$)", compact)
        if pairs and re.fullmatch(r"(?:\d{1,3}(?:\s*[.、:：)）]\s*|\s+)[A-Da-d]{1,4}\s*)+", compact):
            out.extend(f"{n}. {key}" for n, key in pairs)
        else:
            out.append(line)
    return "\n".join(out)


def _key(text, *, explicit=False):
    """Only accept labeled solutions or a dedicated answer entry."""
    marker, note = _MARKER.search(text), _NOTE.search(text)
    analysis = _KEY_END.split(text[note.end():], 1)[0].strip() if note else ""
    if guidance := _GUIDANCE.search(text):
        rest = _KEY_END.split(text[guidance.end():], 1)[0]
        criteria = _NOTE.split(rest, 1)[0].strip()
        if criteria and criteria != analysis:
            analysis = "给分要点 " + criteria + ("\n解析 " + analysis if analysis else "")
    answer = ""
    if marker:
        answer = text[marker.end():]
    elif match := re.search(r"故选\s*[:：]?\s*([A-D](?:[、,，]?[A-D]){0,3})(?![A-Za-z])", text):
        answer = match[1]
    elif "【解答】" in text and (text.count("故答案为") != 1 or re.search(r"[（(]2[）)]", text)):
        answer = text.split("【解答】", 1)[1]
        analysis = analysis.split("【解答】", 1)[0].strip()
    elif match := re.search(r"故答案为\s*[:：]?\s*([^。\n；;]+)", text):
        answer = match[1].rstrip(".")
    elif (explicit and "【分析】" not in text and not _split_options(text)[1]
          and not _HEADING.match(text) and not _BUBBLES.search(text)):
        answer = text
    answer = _NOTE.split(_KEY_END.split(answer, 1)[0], 1)[0].strip()
    return answer, analysis


def _split_options(text):
    markers = list(re.finditer(r"(?<![a-zA-Z])([A-D])\s*[.、:：)）]\s*", text))
    if not markers or "".join(m[1] for m in markers) not in {"AB", "ABC", "ABCD"}:
        return text, []
    values = [text[m.end():markers[i+1].start() if i+1 < len(markers) else None].strip()
              for i, m in enumerate(markers)]
    if not all(values):
        return text, []
    return text[:markers[0].start()].strip(), [m[1]+". "+v for m, v in zip(markers, values)]


def _card_layout(card, q, subject):
    kind, rows = paper_layout._suggest(q, subject == "英语")
    # Imported keys can include several equivalent proofs and worked examples.
    # Bound only the estimate, before reading the teacher's actual space below.
    if subject in ("数学", "物理", "化学") and kind == "blank":
        rows = min(rows, max(5, math.ceil(q["points"]*.8)))
    if re.search("选择|单选|多选", q["question_type"]) or q["options"] or _BUBBLES.search(card):
        return "choice", 1, []
    if "填空" in q["question_type"]:
        kind, rows = "fill", 1
    groups = list(re.finditer(r"[（(]\s*(\d{1,2})\s*[）)]", card))
    if 2 <= len(groups) <= 12 and all(int(m[1]) == i for i, m in enumerate(groups, 1)):
        parts = []
        for i, marker in enumerate(groups):
            content = card[marker.end():groups[i+1].start() if i+1 < len(groups) else None].strip()
            form, count = _area(content, "blank" if subject in ("数学", "物理", "化学") else "lines",
                                max(3, math.ceil(rows/len(groups))))
            if form not in ("blank", "lines", "grid", "fill"):
                form = "lines"
            label = re.split(r"[_\n〔]", content)[0].strip()
            parts.append({"kind": form, "rows": min(20, count), "label": label[:32], "suffix": ""})
        return "parts", rows, parts
    kind, rows = _area(card, kind, rows)
    if kind in ("essay", "grid"):
        return kind, rows, []
    if card and (_WRITING.search(card) or "〔" in card):
        return kind, rows, []
    area, count, parts = paper_parts.writing_areas({"subject": subject}, q, kind, rows)
    if parts and subject in ("数学", "物理", "化学"):
        # The stem supplies the numbering here, not a teacher-set row count.
        # A two-point pair of blanks should not create two proof-sized boxes.
        budget = max(2, math.ceil(q["points"]/len(parts)))
        for part in parts:
            if part["kind"] == "blank":
                if "填空" in q["question_type"]:
                    part.update(kind="fill", rows=1)
                elif q["points"] > 1:
                    part["rows"] = min(part["rows"], budget)
    return area, count, parts


def _area(text, kind, rows):
    shapes = re.findall(r"〔(横线|空白|作文格|方格)(\d{1,4})行〕", text)
    if shapes:
        form = {"横线": "lines", "空白": "blank", "作文格": "essay", "方格": "grid"}[shapes[0][0]]
        return form, min(80, max(1, sum(int(count) for _, count in shapes)))
    if re.search("作文格|写作格", text):
        return "essay", max(rows, 25)
    if re.search("作图|绘图|方格", text):
        return "grid", max(rows, 8)
    if count := re.search(r"(?:横线|留白|空白)\s*(\d{1,2})\s*行", text):
        return ("lines" if "横线" in count[0] else "blank"), min(80, max(1, int(count[1])))
    lines = len(_WRITING.findall(text))
    if lines:
        return ("fill", 1) if lines == 1 else ("lines", min(80, lines))
    return kind, rows


def _card_lines(text):
    # Multi-column cards often extract to one line with more than one number.
    text = re.sub(r"(?<=\s)(?=第\s*\d{1,3}\s*题)", "\n", text.translate(_WIDTH))
    text = re.sub(rf"(?m)(^|\s)(\d{{1,3}})(?:[.、])?\s*(?=[\[（(□○◯〇☐]*A{_SEP}+B)", r"\n\2. ", text)
    return re.sub(r"(?<=\s)(?=\d{1,3}\s*[.、]\s*(?:_{2,}|[（(]\s*\d+\s*分))", "\n", text)


def _title(text, name):
    for line in text.splitlines()[:6]:
        line = line.strip()
        if _Q.match(line) or _HEADING.match(line):
            break
        if line and not re.search("姓名|考号|班级|注意事项", line) and len(line) <= 120:
            return line
    return Path(name.replace("\\", "/")).stem[:120] or "导入试卷"


def _body_and_key(text):
    lines = text.splitlines()
    boundary = next((i for i, line in enumerate(lines) if _KEY_HEAD.fullmatch(line.strip())), len(lines))
    return "\n".join(lines[:boundary]), "\n".join(lines[boundary+1:])


def parse(paper: tuple[str, bytes], card: tuple[str, bytes],
          answers: tuple[str, bytes] | None = None) -> dict:
    """Merge evidence by original question number. The answer card is never an answer key."""
    warnings = []
    ocr = _OCR(warnings)
    if any(Path(name).suffix.lower() == ".txt" for name, _ in (paper, card)):
        raise ValueError("TXT 仅用于参考答案，试卷和答题卡请使用 DOCX、PDF 或图片。")
    source, _ = _read(*paper, ocr)
    card_text, card_pages = _read(*card, ocr)
    extra = _read(*answers, ocr)[0] if answers else ""
    title = _title(source, paper[0])
    match = re.search(r"数学|物理|化学|语文|英语|历史|地理|政治|道德与法治", title+" "+source[:140])
    subject = match[0] if match else ""
    main, appendix = _body_and_key(source)
    questions = _numbered(main, "试卷", warnings)
    cards = _numbered(_card_lines(card_text), "答题卡", warnings)
    embedded = _numbered(_answers(appendix), "答案", warnings)
    external = _numbered(_answers(_body_and_key(extra)[1] or extra), "答案", warnings)
    if not questions:
        warnings.append("未识别出试卷题号，已保留原件，请手动核对并补充题目。")
    elif sorted(questions) != list(range(1, max(questions)+1)):
        warnings.append("试卷题号不从 1 开始或不连续，请核对缺题及原题号。")
    if not cards:
        warnings.append("未识别出答题卡题号，答题区按试卷估算，请对照原件调整。")
    elif cards.keys() != questions.keys():
        warnings.append("试卷和答题卡题号不完全一致，请核对缺题、分页及原题号。")
    if answers and (not external or not external.keys() <= questions.keys()):
        warnings.append("参考答案有无法匹配的题号，请核对答案原件。")
    items, missing, uncertain = [], [], []
    empty = ("", "", None)
    # Prefer paper questions. With an unreadable paper, numbered card areas still
    # let the teacher recover the order without manufacturing a question stem.
    for n in sorted(questions or cards):
        stem, kind, points = questions.get(n, empty)
        body, form, score = cards.get(n, empty)
        internal = embedded.get(n, empty)
        separate = external.get(n, empty)
        if stem.endswith("\n"+title):
            stem = stem[:-len(title)].rstrip()
        marker = min((m for rx in (_MARKER, _NOTE, _GUIDANCE) if (m := rx.search(stem))),
                     key=lambda m: m.start(), default=None)
        inline = ""
        if marker:
            inline, stem = stem[marker.start():], stem[:marker.start()].rstrip()
        stem, options = _split_options(stem)
        kind = kind or form or ("选择题" if options or _BUBBLES.search(body) else "解答题")
        scores = [s for s in (points, score, separate[2], internal[2]) if s]
        if not scores:
            missing.append(n)
        elif len(set(scores)) > 1:
            warnings.append(f"第 {n} 题分值不一致，请核对。")
        keys = [_key(separate[0], explicit=True), _key(internal[0], explicit=True), _key(inline)]
        values = {v for v, _ in keys if v}
        if options or re.search("选择|单选|多选", kind):
            values = {re.sub(r"[\s、,，。.]", "", v).upper() for v in values}
        analysis = next((note for _, note in keys if note), "")
        answer = next(iter(values)) if len(values) == 1 else ""
        if len(values) > 1:
            warnings.append(f"第 {n} 题的参考答案不一致，已留空。")
        q = {"number": n, "stem": stem[:10000], "question_type": kind, "points": scores[0] if scores else 1.0,
             "options": options, "answer": answer[:6000], "analysis": analysis[:10000]}
        area, rows, parts = _card_layout(body, q, subject)
        if area == "choice":
            if not options:
                q["options"] = list("ABCD")
            if answer and not paper_layout.normalized_choice(q):
                warnings.append(f"第 {n} 题未识别出明确的选择答案，已留空。")
                q["answer"] = ""
        if not q["answer"]:
            uncertain.append(n)
        items.append({**q, "kind": area, "rows": rows, "parts": parts})
    if missing:
        warnings.append("未标明分值的题目暂按 1 分，请核对题号 " + "、".join(map(str, missing))+"。")
    if uncertain:
        warnings.append(f"有 {len(uncertain)} 道题未识别出明确答案，请补充答案或手动给分。")
    return {"title": title, "items": items, "warnings": list(dict.fromkeys(warnings)),
            "card_text": card_text, "card_pages": card_pages}
