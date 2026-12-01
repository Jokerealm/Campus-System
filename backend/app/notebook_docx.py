"""Create a student's printable notebook from the complete, scoped collection."""
from __future__ import annotations

from datetime import datetime
from html import unescape
from io import BytesIO
import re
from tempfile import SpooledTemporaryFile

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor
from PIL import Image, ImageOps, UnidentifiedImageError

SUBJECT_NAMES = {"math": "数学", "physics": "物理", "chemistry": "化学", "chinese": "语文",
                 "english": "英语", "biology": "生物", "other": "其他"}
DOCX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def clean(value) -> str:
    if value is None:
        return ""
    return re.sub(r"[^\x09\x0A\x0D\x20-\uD7FF\uE000-\uFFFD\U00010000-\U0010FFFF]", "", str(value)).strip()


def plain_html(value) -> str:
    html = re.sub(r"(?i)<br\s*/?>|</p>|</li>", "\n", str(value or ""))
    return clean(unescape(re.sub(r"<[^>]+>", "", html)))


def _setup(document):
    section = document.sections[0]
    section.page_width, section.page_height = Cm(21), Cm(29.7)
    section.left_margin = section.right_margin = Cm(2.25)
    section.top_margin, section.bottom_margin = Cm(2.1), Cm(1.9)
    for name, size, color in [("Normal", 11, "242F3C"), ("Title", 23, "111111"),
                              ("Heading 1", 17, "174D78"), ("Heading 2", 13, "192F45")]:
        style = document.styles[name]
        style.font.name = "Calibri"
        style.element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
        style.font.size = Pt(size)
        style.font.color.rgb = RGBColor.from_string(color)
        fmt = style.paragraph_format
        fmt.space_before, fmt.space_after = Pt(8 if name.startswith("Heading") else 0), Pt(5)
        fmt.line_spacing = 1.25
        border = style.element.find(".//" + qn("w:pBdr"))
        if border is not None:
            border.getparent().remove(border)
    footer = section.footer.paragraphs[0]
    footer.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    footer.add_run("错题本    ").font.size = Pt(9)
    field = OxmlElement("w:fldSimple")
    field.set(qn("w:instr"), "PAGE")
    footer._p.append(field)


def _labelled(document, label, value):
    value = clean(value)
    if not value:
        return
    para = document.add_paragraph()
    run = para.add_run(label + "    ")
    run.bold = True
    para.add_run(value)
    return para


def _picture(document, payload, alt, max_height=12.2):
    if not payload:
        return False
    try:
        with Image.open(BytesIO(payload)) as original:
            image = ImageOps.exif_transpose(original)
            image.thumbnail((2400, 2400), Image.Resampling.LANCZOS)
            width, height = image.size
            stream = BytesIO()
            if original.format == "JPEG" or image.mode == "CMYK":
                image.convert("RGB").save(stream, "JPEG", quality=92)
            else:
                image.save(stream, "PNG")
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        return False
    stream.seek(0)
    physical_width = min(16.4, max_height * width / height, max(3.5, width * 2.54 / 125))
    p = document.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_after = Pt(7)
    # An inline image needs automatic line spacing, including for tall portrait photos.
    p.paragraph_format.line_spacing = 1.0
    shape = p.add_run().add_picture(stream, width=Cm(physical_width))
    shape._inline.docPr.set("descr", alt)
    return True


def _coach_sections(document, coach, variant_image, printed_answer, printed_solution):
    analysis = coach.get("analysis") or {}
    if clean(analysis.get("answer")) != clean(printed_answer):
        _labelled(document, "参考解答", analysis.get("answer"))
    steps = analysis.get("steps") or []
    if steps and clean("\n".join(steps)) != clean(printed_solution):
        _labelled(document, "解题步骤", "\n".join(f"{i}. {clean(step)}" for i, step in enumerate(steps, 1)))
    for i, variant in enumerate(coach.get("variants") or [], 1):
        prompt = _labelled(document, f"变式练习 {i}", variant.get("stem"))
        if diagram := variant.get("diagram"):
            if prompt is not None:
                prompt.paragraph_format.keep_with_next = True
            _picture(document, variant_image(diagram), f"变式 {i} 配图", max_height=5 if diagram.get("kind") == "drawing" else 7.5)
        _labelled(document, "变式答案", variant.get("answer"))
        _labelled(document, "解题过程", variant.get("solution"))
    for attempt in coach.get("attempts") or []:
        target = "原题" if attempt.get("target") == "original" else "变式"
        verdict = attempt.get("is_correct")
        result = "正确" if verdict is True else "待订正" if verdict is False else ""
        duration = attempt.get("used_seconds")
        meta = " · ".join(x for x in [target, result, f"{duration} 秒" if duration is not None else "",
                          str(attempt.get("created_at") or "")[:10]] if x)
        _labelled(document, "复习记录", f"{meta}\n{clean(attempt.get('answer_text'))}")
        _labelled(document, "反馈", attempt.get("feedback"))


def write_notebook(student_id, entries, read_photo, read_coach, variant_image):
    document = Document()
    _setup(document)
    document.core_properties.title = "个人错题本"
    document.add_paragraph("个人错题本", style="Title")
    document.add_paragraph(f"学生 {clean(student_id)}    共 {len(entries)} 题    导出日期 {datetime.now().date().isoformat()}")
    subject = None
    original_numbers = {}
    for number, entry in enumerate(entries, 1):
        name = SUBJECT_NAMES.get(entry["subject"], entry["subject"])
        if name != subject:
            document.add_heading(clean(name), level=1)
            subject = name
        q = entry.get("question") or {}
        coach = read_coach(entry) or {}
        solved = (coach.get("analysis") or {}) if q.get("needs_review") else {}
        topic = clean(solved.get("topic") or entry.get("topic") or q.get("topic"))
        document.add_heading(f"第 {number} 题" + (f"    {topic}" if topic else ""), level=2)
        part = f"原图第 {q.get('photo_part')} 道，共 {q['photo_parts']} 道" if q.get("photo_parts", 1) > 1 else ""
        info = [f"{clean(entry.get('grade'))} 年级", clean(entry.get("created_at"))[:10],
                clean(solved.get("question_type") or q.get("question_type")), clean(q.get("error_type")), part]
        metadata = document.add_paragraph("    ·    ".join(value for value in info if value))
        metadata.paragraph_format.keep_with_next = True
        stem = plain_html(q.get("stem_html")) or clean(q.get("stem_text"))
        if stem:
            document.add_paragraph(stem)
        else:
            document.add_paragraph("题目见原图，文字待补充。")
        for option in q.get("options") or []:
            if isinstance(option, dict):
                _labelled(document, clean(option.get("label")), option.get("text") or plain_html(option.get("content_html")))
        group = entry.get("photo_group") or entry["wrong_question_id"]
        if group in original_numbers:
            document.add_paragraph(f"原始照片见第 {original_numbers[group]} 题。")
        elif _picture(document, read_photo(entry), f"第 {number} 题原始照片"):
            original_numbers[group] = number
        else:
            document.add_paragraph("原图文件缺失或无法解码。")
        if q.get("review_note"):
            document.add_paragraph(clean(q["review_note"]))
        printed_answer = q.get("answer_text") or plain_html(q.get("answer_html"))
        printed_solution = q.get("analysis_text") or plain_html(q.get("analysis_html"))
        _labelled(document, "原题答案", printed_answer)
        _labelled(document, "原题解析", printed_solution)
        _coach_sections(document, coach, variant_image, printed_answer, printed_solution)
        if not coach.get("variants") and stem:
            document.add_paragraph("正在准备变式练习，完成后可重新下载。" if coach.get("preparing")
                                   else "暂未匹配到已核验的变式练习。")
    stream = SpooledTemporaryFile(max_size=8 * 1024 * 1024)
    try:
        document.save(stream)
        stream.seek(0)
        return stream
    except Exception:
        stream.close()
        raise
