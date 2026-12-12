"""Pagination, printable A4 sheets and local reader for a frozen teacher paper.

Page plans contain geometry and public labels only. They can be stored as JSON
with a print version and reused without recalculating the position of any mark.
"""
from __future__ import annotations

import math
import re
import unicodedata
from functools import lru_cache
from io import BytesIO
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

from app import paper_figures, paper_parts

LEFT, RIGHT = 108, 1546
END = 2065
GAP = 14
QR_X, QR_Y = 1227, 2088
QR_SIDE = 186
QR_PADDING = 24
ESSAY_COLS = 20
FIGURE_WIDTHS = (0, 450, 600, 800)
INK = (20, 34, 48)
SLATE = (66, 84, 102)
MUTED = (104, 122, 138)
BORDER = (129, 145, 157)
SOFT = (238, 243, 247)
WHITE = (255, 255, 255)


def normalized_choice(q):
    if not q.get("options"):
        return ""
    key = unicodedata.normalize("NFKC", str(q.get("answer", ""))).upper()
    key = re.sub(r"[\s、,;]+", "", key)
    if not re.fullmatch("[A-D]{1,4}", key) or len(set(key)) != len(key):
        return ""
    return "".join(sorted(key))


def is_choice(q):
    return bool(normalized_choice(q)) or q.get("import_space", {}).get("kind") == "choice"


def paragraph_style(*, title=False):
    return {"font": "yahei", "bold": title, "italic": False, "underline": False,
            "align": "center" if title else "left"}


def _suggest(q, english):
    if is_choice(q):
        return "choice", 1
    kind = q.get("question_type", "")
    stem = unicodedata.normalize("NFKC", q.get("stem", ""))
    answer = q.get("answer", "")
    points = float(q.get("points", 0))
    chars = math.ceil(len(answer) / 21)
    sections = max(1, len(re.findall(r"\(\d+\)", stem)), stem.count("？"))
    chinese_count = re.findall(r"(\d{2,4})\s*(?:个汉字|字)(?!母)", stem)
    words = re.findall(r"(\d{2,4})\s*(?:(?:English\s+)?words?\b|个?单词|词)", stem, re.I)
    writing = re.search("作文|写作|续写|书面表达", kind)
    if words or (writing and english):
        count = max(map(int, words)) if words else max(45, math.ceil(points * 8))
        return "lines", min(80, 3 + math.ceil(count / 8))
    if writing or chinese_count:
        count = max(map(int, chinese_count)) if chinese_count else max(120, math.ceil(points * 18))
        # Extra space for paragraph indentation, title, and punctuation.
        return "essay", min(80, math.ceil((count + max(40, math.ceil(count / 10))) / ESSAY_COLS))
    # A teacher can rescale every problem to 100 points. Limit only the
    # score-based estimate, never the rows required by the answer or subparts.
    points = min(points, 18)
    if re.search("绘图|作图|画图|制图", kind) or re.search("画出.{0,12}(坐标|函数图|示意图|折线图|柱状图)", stem):
        return "grid", min(28, max(9, math.ceil(points), sections * 4))
    if re.search("填空|排序", kind):
        return "lines", min(12, max(1, chars, math.ceil(stem.count("___") / 2)))
    if re.search("计算|证明|解答|应用|推断", kind):
        return "blank", min(40, max(5, math.ceil(points * .88), chars + 2, sections * 3))
    return "lines", min(60, max(3, math.ceil(points * .72), chars + 1, sections * 2))


def defaults(paper, *, legacy=False):
    items = []
    for q in paper["items"]:
        english = paper.get("subject") in ("英语", "english") or q.get("course_id", "").endswith("-english")
        kind, rows = _suggest(q, english)
        figure = 2 if paper_figures.available(q) else 0
        if figure and kind == "blank":
            # There is also room for calculations just beside the drawing.
            rows = max(3, rows-2)
        parts = []
        if not legacy:
            kind, rows, parts = paper_parts.writing_areas(paper, q, kind, rows)
        if imported := q.get("import_space"):
            kind, rows, parts = imported["kind"], imported["rows"], imported.get("parts", [])
        parts = [{"style": paragraph_style(), **part} for part in parts]
        items.append({"kind": kind, "rows": rows, "parts": parts, "style": paragraph_style(),
                      "prompt": "", "break_before": False,
                      "font_size": 11, "figure_size": figure})
    instructions = "请在题号对应的区域内作答，保持四角标记和二维码清晰。"
    if any(item["kind"] == "choice" for item in items):
        instructions = "选择题请用深色笔涂满圆圈，其他题在指定区域作答。请保留四角标记和二维码。"
    return {"title": paper["title"][:120], "instructions": instructions, "columns": 2, "barcode": False,
            "title_style": paragraph_style(title=True), "instruction_style": paragraph_style(),
            "spacing": 9, "title_size": 18, "instruction_size": 11, "items": items}


@lru_cache(maxsize=2)
def _font_path(bold):
    files = (
        "C:/Windows/Fonts/msyhbd.ttc" if bold else "C:/Windows/Fonts/msyh.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc" if bold
        else "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
        "C:/Windows/Fonts/msyh.ttc", "C:/Windows/Fonts/simhei.ttf",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
        "/System/Library/Fonts/PingFang.ttc",
    )
    for file in files:
        if Path(file).is_file():
            return file
    raise ValueError("生成答题卡需要中文字体，请在服务端安装微软雅黑或 Noto Sans CJK。")


@lru_cache(maxsize=128)
def _font(size, bold=False, family="yahei"):
    alternatives = {
        "song": ("C:/Windows/Fonts/simsun.ttc", "/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc", "/System/Library/Fonts/Supplemental/Songti.ttc"),
        "hei": ("C:/Windows/Fonts/simhei.ttf", "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc", "/System/Library/Fonts/STHeiti Medium.ttc"),
        "kai": ("C:/Windows/Fonts/simkai.ttf", "/usr/share/fonts/truetype/arphic/ukai.ttc", "/System/Library/Fonts/Supplemental/Kaiti.ttc"),
    }
    path = next((p for p in alternatives.get(family, ()) if Path(p).is_file()), None) or _font_path(bold)
    # Noto Sans CJK bundles the Simplified Chinese face at index 2.
    return ImageFont.truetype(path, size, index=2 if "Noto" in path and "CJK" in path else 0)


_SCRIPTS = re.compile(r"([₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎]+|[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾]+)")


def _runs(value, size, bold, family="yahei"):
    # Some CJK font files report a glyph width but print a square for ₂ or ⁺.
    # Use the same baseline shifts and advances in layout and in the PDF.
    for i, run in enumerate(_SCRIPTS.split(value)):
        if not run:
            continue
        if i % 2:
            shift = .24 if 0x2080 <= ord(run[0]) <= 0x208E else -.32
            yield unicodedata.normalize("NFKC", run), _font(round(size*.71), bold, family), round(size*shift)
        else:
            yield run, _font(size, bold, family), 0


def _length(value, size, bold=False, family="yahei"):
    return sum(face.getlength(run) for run, face, _ in _runs(value, size, bold, family))


def _wrap(value, size, width, bold=False, family="yahei"):
    """Wrap Chinese or unbroken characters and prefer whole Latin words."""
    lines, line = [], ""
    for segment in value.replace("\r\n", "\n").split("\n"):
        segment = " ".join(segment.split())
        for token in re.findall(r"[A-Za-z0-9_]+|.", segment):
            if _length(line + token, size, bold, family) > width and line:
                lines.append(line.rstrip())
                line = ""
            if _length(token, size, bold, family) > width:
                for char in token:
                    if _length(line + char, size, bold, family) > width:
                        lines.append(line)
                        line = ""
                    line += char
            else:
                line += token if line else token.lstrip()
        if line:
            lines.append(line.rstrip())
            line = ""
    return lines


def _styled_wrap(value, size, width, style):
    return _wrap(value, size, width - (round(size*.34) if style["italic"] else 0),
                 style["bold"], style["font"])


def _px(points):
    """Printed type sizes are specified in points on a 200 dpi page."""
    return round(points * 200 / 72)


def _header(layout):
    size = _px(layout.get("title_size", 18))
    title_style = layout.get("title_style") or paragraph_style(title=True)
    instruction_style = layout.get("instruction_style") or paragraph_style()
    title = _styled_wrap(layout["title"], size, 1160, title_style)
    instructions_size = _px(layout.get("instruction_size", 11))
    instructions = _styled_wrap(layout["instructions"], instructions_size, RIGHT-LEFT-52, instruction_style)
    if len(instructions) > 6:
        instructions = _styled_wrap(" ".join(instructions), instructions_size, RIGHT-LEFT-52, instruction_style)
    identity = max(240, 159 + len(title)*(size+10))
    start = identity + 76 + (len(instructions)*(instructions_size+12)+22 if instructions else 0)
    if start > END - 360:
        raise ValueError("标题与作答说明占用空间过多，请缩小字号或精简文字。")
    return {"title": title, "size": size, "instructions": instructions, "identity": identity,
            "title_style": title_style, "instruction_style": instruction_style,
            "instruction_size": instructions_size, "start": start}


def _exam_header(header):
    # At 200 dpi the 560 x 236 px frame measures 71.1 x 30.0 mm. Store its
    # precise position with this edition, independent of future header changes.
    top = header["identity"] - 24
    box = [RIGHT-560, top, RIGHT, top+236]
    start = header["start"] + (box[3]-30) - header["identity"]
    if start > END - 360:
        raise ValueError("首页贴码区空间不足，请缩小字号或精简标题和作答说明。")
    return {**header, "barcode_box": box, "start": start}


def barcode_box(page):
    """Rectangle in the rectified scan. Legacy editions and later pages have none."""
    box = page.get("header", {}).get("barcode_box")
    return tuple(box) if box else None


def _instruction_origin(page):
    box = barcode_box(page)
    return box[3]-30 if box else page["header"]["identity"]


def _block_info(number, question, config, width):
    size = _px(config.get("font_size", 11))
    style = config.get("style") or paragraph_style()
    prompt = _styled_wrap(config["prompt"], size, width-50, style)
    band = size + 30
    label = question.get("question_type") or "主观题"
    if config["kind"] == "choice":
        key = normalized_choice(question)
        if key:
            label = "多选" if len(key) > 1 else "单选"
        elif re.search("多选|多项", label):
            label = "多选"
        else:
            label = "单选" if re.search("单选|单项", label) else "选择题"
    figure_size = config.get("figure_size", 0)
    figure = None
    if figure_size:
        if not paper_figures.available(question):
            raise ValueError(f"第 {number} 题没有可以添加的底图。")
        w = FIGURE_WIDTHS[figure_size]
        figure = {"width": w, "height": round(w*2/3)}
    return {"number": number, "label": label, "points": f"{question['points']:g} 分",
            "prompt": prompt, "style": style, "size": size, "band": band, "figure": figure,
            "head": band + ((size+10)*len(prompt)+10 if prompt else 0)}


def _figure_band(info):
    return info["figure"]["height"]+26 if info["figure"] else 0


def _part_bands(parts, size, step):
    """Neighboring short blanks share a row. Longer responses keep the full width."""
    if not 1 <= len(parts) <= 12:
        raise ValueError("一道大题应有 1 至 12 个小题。")
    width = RIGHT-LEFT-24
    bands = []
    for index, part in enumerate(parts, 1):
        if not 1 <= part["rows"] <= 20 or part["kind"] not in ("blank", "lines", "grid", "fill"):
            raise ValueError("请核对小题的样式和留白行数。")
        short = part["kind"] == "fill"
        suffix = part["suffix"] if short else ""
        title = f"（{index}）" + part["label"]
        style = part.get("style") or paragraph_style()
        used = math.ceil(_length(title, size, style["bold"], style["font"])+_length(suffix, size))+68
        inline = short and style["align"] == "left" and used+300 <= width
        pairable = inline and part["rows"] == 1 and used+220 <= width//2
        titles = [] if inline else _styled_wrap(title, size, width-125, style)
        lead = 0 if inline else len(titles)*(size+10)+9
        cell = {"part": index, "kind": part["kind"], "label": title, "suffix": suffix,
                "titles": titles, "style": style, "x": LEFT+12, "width": width, "continued": False}
        if pairable and bands and bands[-1]["pairable"]:
            other = bands[-1]
            other["cells"][0]["width"] = width//2
            cell.update(x=LEFT+12+width//2, width=width//2)
            other["cells"].append(cell)
            other["pairable"] = False
        else:
            bands.append({"cells": [cell], "lead": lead, "rows": part["rows"], "step": step,
                          "height": lead+part["rows"]*step+20, "pairable": pairable})
    return bands


def _part_blocks(info, item, step, start, y, *, can_move=True):
    """Keep each small question intact unless it cannot fit even on a fresh page."""
    pending = _part_bands(item["parts"], info["size"], step)
    offset = 0
    while pending:
        overhead = info["head"]+_figure_band(info)+10
        capacity = END-start-overhead
        remaining = sum(b["height"] for b in pending)
        needed = remaining if remaining <= capacity else pending[0]["height"]
        if can_move and y > start and y+overhead+needed > END:
            y = start
        free = END-y-overhead
        cells, taken = [], 0
        while pending:
            band = pending[0]
            if band["height"] > free:
                rows = (free-band["lead"]-20)//step
                fresh_capacity = END-start-info["head"]-10
                if cells and (band["height"] <= fresh_capacity or rows < 3):
                    break
                if rows < 1:
                    raise ValueError(f"第 {info['number']} 题放不下，请缩小题图或精简小题提示。")
                # Split only this exceptionally tall writing area. Reprint the
                # same part number on the next page, never a new scoring item.
                if band["rows"]-rows < 3:
                    rows = min(rows, math.ceil(band["rows"]/2))
                pending[0] = {**band, "rows": band["rows"]-rows, "height": band["height"]-rows*step,
                              "cells": [{**c, "continued": True} for c in band["cells"]]}
                band = {**band, "rows": rows, "height": band["lead"]+20+rows*step,
                        "cells": [{**c, "suffix": ""} for c in band["cells"]]}
            else:
                pending.pop(0)
            for cell in band["cells"]:
                cells.append({**cell, "y": END-free-6, "height": band["height"], "step": step,
                              "rows": band["rows"], "lead": band["lead"], "separator": taken > 0})
            free -= band["height"]
            taken += band["rows"]*len(band["cells"])
        yield {**info, "kind": "parts", "y": y, "height": END-free-y, "offset": offset,
               "rows": taken, "step": step, "parts": cells}
        offset += taken
        info = {**info, "figure": None}
        y = start


def plan(paper, layout):
    questions, entries = paper["items"], layout["items"]
    columns = layout["columns"]
    if not 1 <= len(entries) <= 100 or len(entries) != len(questions):
        raise ValueError("请逐题配置答题区域，每份试卷最多 100 题。")
    if columns not in (1, 2, 3) or layout["spacing"] not in (7, 9, 11):
        raise ValueError("请选择有效的栏数和行距。")
    header = _header(layout)
    line_height = round(layout["spacing"] * 200 / 25.4)
    pages = []

    def new_page():
        page_header = _exam_header(header) if not pages and layout.get("barcode", False) else header
        page = {"numbers": [], "blocks": [], "bubbles": {}, "header": page_header}
        pages.append(page)
        return page, page_header["start"]

    page, y = new_page()
    i = 0
    while i < len(entries):
        item = entries[i]
        if item["break_before"] and page["numbers"]:
            page, y = new_page()
        if item["kind"] == "choice":
            cells = []
            # Let a diagram span more room than the standard choice columns.
            # A wider drawing must never spill into an adjacent bubble region.
            count = columns
            for j in range(i, min(i+columns, len(entries))):
                entry = entries[j]
                if entry["kind"] != "choice" or (j > i and entry["break_before"]):
                    break
                fit = (RIGHT-LEFT) // (FIGURE_WIDTHS[entry.get("figure_size", 0)]+42)
                if j-i >= min(count, fit):
                    count = min(count, j-i)
                    break
                count = min(count, fit)
            width = (RIGHT-LEFT) // count
            while i < len(entries) and len(cells) < count:
                cfg = entries[i]
                if cfg["kind"] != "choice" or (cells and cfg["break_before"]):
                    break
                if not is_choice(questions[i]):
                    raise ValueError(f"第 {i+1} 题不支持 A-D 填涂。")
                cells.append(_block_info(i+1, questions[i], cfg, width-6))
                i += 1
            height = max(c["head"]+_figure_band(c) for c in cells) + 84
            if header["start"]+height > END or (not page["numbers"] and y+height > END):
                raise ValueError(f"第 {cells[0]['number']} 题所在栏过高，请减少列数、缩小题图或精简提示。")
            if y + height > END:
                page, y = new_page()
            for col, cell in enumerate(cells):
                x = LEFT + col*width
                page["numbers"].append(cell["number"])
                page["bubbles"][cell["number"]] = [
                    [x+round((width-6)*(2*k+1)/8)+20, y+height-42] for k in range(4)
                ]
            page["blocks"].append({"kind": "choice", "cells": cells, "width": width, "y": y, "height": height})
            y += height + GAP
            continue

        if item["kind"] == "parts":
            info = _block_info(i+1, questions[i], item, RIGHT-LEFT)
            for block in _part_blocks(info, item, line_height, header["start"], y, can_move=bool(page["numbers"])):
                if block["y"] < y:
                    page, y = new_page()
                page["numbers"].append(i+1)
                page["blocks"].append(block)
                y += block["height"] + GAP
            i += 1
            continue
        if item["kind"] not in ("lines", "blank", "grid", "essay", "fill") or not 1 <= item["rows"] <= 80:
            raise ValueError(f"请核对第 {i+1} 题的书写区与行数。")
        info = _block_info(i+1, questions[i], item, RIGHT-LEFT)
        remaining = item["rows"]
        while remaining:
            # The drawing and question number are inseparable. Only the first
            # section carries the drawing. All sections retain their own rows.
            overhead = info["head"] + _figure_band(info) + 22
            capacity = (END-header["start"]-overhead) // line_height
            available = (END-y-overhead) // line_height
            if capacity < 1:
                raise ValueError(f"第 {i+1} 题放不下，请缩小题图、字号或精简提示。")
            if page["numbers"] and (available < min(remaining, 3) or (available < remaining <= capacity)):
                page, y = new_page()
                available = capacity
            if available < 1:
                raise ValueError(f"第 {i+1} 题在首页放不下，请缩小题图或精简提示。")
            take = min(remaining, available)
            if 0 < remaining - take < capacity // 3:
                take = min(take, math.ceil(remaining / 2))
            height = overhead + take*line_height
            page["numbers"].append(i+1)
            page["blocks"].append({**info, "kind": item["kind"], "y": y, "height": height,
                                   "rows": take, "offset": item["rows"]-remaining, "step": line_height})
            y += height + GAP
            remaining -= take
            if remaining:
                page, y = new_page()
                info = {**info, "figure": None}
        i += 1
    return pages


def regions(page):
    """Map hit areas to exact print coordinates, independent of preview zoom."""
    from app.scan_grading import WIDTH, HEIGHT

    def area(number, x, y, width, height, step=0):
        return {"number": number, "x": x/WIDTH, "y": y/HEIGHT, "width": width/WIDTH,
                "height": height/HEIGHT, "row_height": step/HEIGHT}

    header = page["header"]
    result = [area(0, 231, 106, WIDTH-462, header["identity"]-146)]
    if header["instructions"]:
        y = _instruction_origin(page) + 52
        result.append(area(-1, LEFT, y, RIGHT-LEFT, header["start"]-y-24))
    for block in page["blocks"]:
        y, h = block["y"], block["height"]
        if block["kind"] == "choice":
            width = block["width"]
            for i, cell in enumerate(block["cells"]):
                result.append(area(cell["number"], LEFT+i*width, y, width-6, h))
        elif block["kind"] == "parts":
            result.append(area(block["number"], LEFT, y, RIGHT-LEFT, h))
            for part in block["parts"]:
                child = area(block["number"], part["x"], part["y"], part["width"], part["height"], part["step"])
                result.append({**child, "part": part["part"]})
        else:
            result.append(area(block["number"], LEFT, y, RIGHT-LEFT, h, block["step"]))
    return result


def text_regions(page):
    """Editable text only. Printed numbers, scores and bubble coordinates are immutable."""
    from app.scan_grading import WIDTH, HEIGHT
    header = page["header"]
    areas = []

    def add(number, x, y, width, height, part=0):
        areas.append({"number": number, "x": x/WIDTH, "y": y/HEIGHT, "width": width/WIDTH,
                      "height": height/HEIGHT, **({"part": part} if part else {})})

    add(0, 246, 111, WIDTH-492, header["identity"]-149)
    origin = _instruction_origin(page)
    add(-1, LEFT+17, origin+45, RIGHT-LEFT-34, max(40, header["start"]-origin-61))
    for b in page["blocks"]:
        width = b.get("width", RIGHT-LEFT)
        for index, info in enumerate(b.get("cells", [b])):
            x = LEFT+width*index
            if info["prompt"]:
                add(info["number"], x+15, b["y"]+info["band"], width-34, info["head"]-info["band"])
            else:
                add(info["number"], x+19, b["y"]+info["band"], width-45, info["size"]+10)
        for p in b.get("parts", []):
            top = p["y"] if p["titles"] else p["y"]+p["step"]-b["size"]-8
            add(b["number"], p["x"]+5, top, p["width"]-10,
                max(b["size"]+12, p["lead"]), p["part"])
    return areas


def _code(version, index):
    if not re.fullmatch("[a-fA-F0-9]{16}", version):
        raise ValueError("无效的答题卡版本。")
    params = cv2.QRCodeEncoder_Params()
    params.version = 2
    params.correction_level = cv2.QRCodeEncoder_CORRECT_LEVEL_M
    data = cv2.QRCodeEncoder_create(params).encode(f"CS1:{version}:{index+1}")
    side = data.shape[0] * (QR_SIDE // data.shape[0])
    return Image.fromarray(data).resize((side, side), Image.Resampling.NEAREST)


def render(paper, layout, version, pages, index):
    from app import scan_grading as scans

    page = pages[index]
    header = page["header"]
    image = Image.new("RGB", (scans.WIDTH, scans.HEIGHT), WHITE)
    draw = ImageDraw.Draw(image)

    def text(x, y, value, size, color=INK, *, bold=False, align="m"):
        if not _SCRIPTS.search(value):
            draw.text((x, y), value, font=_font(size, bold), fill=color, anchor=align+"m")
            return
        x -= _length(value, size, bold)*{"l": 0, "m": .5, "r": 1}[align]
        for run, face, shift in _runs(value, size, bold):
            draw.text((x, y+shift), run, font=face, fill=color, anchor="lm")
            x += face.getlength(run)

    def line(x1, y1, x2, y2, color=BORDER, width=2):
        draw.line((x1, y1, x2, y2), fill=color, width=width)

    def paragraph(left, right, mid, value, size, style, color=INK):
        if not value:
            return
        family, bold = style["font"], style["bold"]
        width = math.ceil(_length(value, size, bold, family))
        skew = .22 if style["italic"] else 0
        pad = round(size*.22)+3
        top = size+pad
        glyphs = Image.new("L", (width+2*pad, 2*top))
        mask = ImageDraw.Draw(glyphs)
        cursor = pad
        for run, face, shift in _runs(value, size, bold, family):
            mask.text((cursor, top+shift), run, font=face, fill=255, anchor="lm",
                      stroke_width=1 if bold and family != "yahei" else 0)
            cursor += face.getlength(run)
        if skew:
            glyphs = glyphs.transform(glyphs.size, Image.Transform.AFFINE,
                                      (1, skew, -skew*top, 0, 1, 0), Image.Resampling.BICUBIC)
        start = {"left": left, "center": (left+right-width)/2, "right": right-width}[style["align"]]
        start = round(start)
        image.paste(color, (start-pad, round(mid)-top, start-pad+glyphs.width, round(mid)+top), glyphs)
        if style["underline"]:
            bottom = round(mid+size*.62)
            line(start, bottom, start+width, bottom, color, max(2, round(size/20)))

    for marker, (x, y) in scans.MARKERS.items():
        data = cv2.aruco.generateImageMarker(scans.ARUCO, marker, scans.MARK_SIZE)
        image.paste(Image.fromarray(data), (x, y))
    # The print version and page number bind the scan to the saved layout.
    qr = _code(version, index)
    image.paste(qr, (QR_X+(QR_SIDE-qr.width)//2, QR_Y+(QR_SIDE-qr.height)//2))
    center = scans.WIDTH // 2
    total = sum(float(q["points"]) for q in paper["items"])
    line(247, 90, 430, 90)
    line(scans.WIDTH-430, 90, scans.WIDTH-247, 90)
    text(center, 90, f"CAMPUS    /    答题卡       {len(paper['items'])} 题     {total:g} 分", 26, SLATE, bold=True)
    is_legacy = "instruction_size" not in header
    for row, value in enumerate(header["title"]):
        title_y = (150+row*(header["size"]+8) if is_legacy
                   else 117+header["size"]/2+row*(header["size"]+10))
        paragraph(247, scans.WIDTH-247, title_y, value, header["size"],
                  header.get("title_style", paragraph_style(title=True)))
    box = barcode_box(page)
    for k, field in enumerate(("姓名", "班级", "学号")):
        x, y = LEFT+23+k*490, header["identity"]
        if box:
            x, y = LEFT+23, box[1]+38+k*80
        text(x, y, field, 29, SLATE, align="l")
        line(x+78, y+17, box[0]-70 if box else x+412, y+17, SLATE)
    if box:
        draw.rectangle(box, outline=BORDER, width=2)
        text((box[0]+box[2])//2, (box[1]+box[3])//2, "条形码粘贴区", 31, (159, 173, 185))
    y = _instruction_origin(page)
    if header["instructions"]:
        draw.rounded_rectangle((LEFT, y+52, RIGHT, header["start"]-24), radius=11, fill=SOFT)
        font = header.get("instruction_size", 25)
        for k, value in enumerate(header["instructions"]):
            paragraph(LEFT+25, RIGHT-25, y+64+font*.75+k*(font+12), value, font,
                      header.get("instruction_style", paragraph_style()), SLATE)
    else:
        line(LEFT, y+46, RIGHT, y+46, SLATE)

    def heading(info, x, right, top, bottom, *, choice=False):
        size, number = info["size"], info["number"]
        band = info["band"]
        mid = top + band/2
        draw.rounded_rectangle((x, top, right, bottom), radius=9, outline=BORDER, width=2)
        draw.rectangle((x+3, top+3, right-3, top+band), fill=SOFT)
        draw.rectangle((x+2, top+4, x+9, top+band), fill=SLATE)
        title = f"第 {number} 题" + ("（续）" if info.get("offset") else "")
        text(x+23, mid, title, size, bold=True, align="l")
        label_x = x+51+_font(size, True).getlength(title)
        score_x = right-19
        minor = round(size*.87)
        if not info.get("offset"):
            text(score_x, mid, info["points"], minor, SLATE, align="r")
            score_x -= _font(minor).getlength(info["points"])+14
        if label_x+_font(minor).getlength(info["label"]) < score_x:
            text(label_x, mid, info["label"], minor, SLATE, align="l")
        for j, value in enumerate(info["prompt"]):
            paragraph(x+23, right-23, top+band+10+size/2+j*(size+10), value, size,
                      info.get("style", paragraph_style()), SLATE)
        if fig := info["figure"]:
            w, h = fig["width"], fig["height"]
            drawing = paper_figures.draw(paper["items"][number-1], w, h)
            # Place the diagram clear of the ruled area so students can draw
            # construction lines without covering the writing or OMR circles.
            left = (x+right-w)//2 if choice else right-w-42
            image.paste(drawing, (left, top+info["head"]+13))
        return top + info["head"] + _figure_band(info)

    def graph_grid(left, right, baseline, rows, step):
        cell = round(5 * 200 / 25.4)
        cols = (right-left-40) // cell
        down = (rows*step) // cell
        x0 = (left+right)//2 - cols*cell//2
        y0 = baseline+11+(rows*step-down*cell)//2
        for col in range(cols+1):
            x = x0+col*cell
            line(x, y0, x, y0+down*cell, BORDER if col % 5 == 0 else (188, 198, 208), 1)
        for row in range(down+1):
            y = y0+row*cell
            line(x0, y, x0+cols*cell, y, BORDER if row % 5 == 0 else (188, 198, 208), 1)

    def print_part(part, size):
        left = part["x"]+12
        right = part["x"]+part["width"]-12
        y, step = part["y"], part["step"]
        if part["separator"] and part["kind"] != "fill":
            line(left, y, right, y, (199, 209, 219), 1)
        baseline = y+part["lead"]
        style = part.get("style", paragraph_style())
        for j, title in enumerate(part["titles"]):
            paragraph(left-9, right-54, y+15+size/2+j*(size+10), title, size, style)
        if part["continued"]:
            text(right, y+15+size/2, "续", size-3, SLATE, align="r")
        if part["kind"] == "grid":
            graph_grid(left, right, baseline, part["rows"], step)
        elif part["kind"] == "lines":
            for row in range(1, part["rows"]+1):
                level = baseline+row*step
                line(left+10, level, right-6, level, BORDER)
        elif part["kind"] == "fill":
            for row in range(1, part["rows"]+1):
                start, end = left, right
                level = baseline+row*step
                if row == 1 and not part["titles"]:
                    label = part["label"]
                    paragraph(left-9, right, level-size*.42, label, size, style)
                    start += round(_length(label, size, style["bold"], style["font"]))+7
                if row == part["rows"] and part["suffix"]:
                    suffix = part["suffix"]
                    text(end, level-size*.42, suffix, size, align="r")
                    end -= round(_length(suffix, size))+14
                line(start, level, end, level, SLATE)

    for block in page["blocks"]:
        top, kind = block["y"], block["kind"]
        bottom = top+block["height"]
        if kind == "choice":
            width = block["width"]
            for col, cell in enumerate(block["cells"]):
                x = LEFT + col*width
                no = cell["number"]
                circles = page["bubbles"].get(no) or page["bubbles"][str(no)]
                if is_legacy:
                    draw.rounded_rectangle((x, top, x+width-6, bottom), radius=10, outline=BORDER, width=2)
                    text(x+44, top+31, str(no), 29, bold=True)
                    text(x+44, top+68, cell["points"], 18, SLATE)
                    for row, value in enumerate(cell["prompt"]):
                        text(x+22, top+102+row*33, value, 23, SLATE, align="l")
                else:
                    heading(cell, x, x+width-6, top, bottom, choice=True)
                for letter, (bx, by) in zip("ABCD", circles):
                    text(bx-(36 if is_legacy else 46), by, letter, cell.get("size", 23), SLATE)
                    draw.ellipse((bx-19, by-19, bx+19, by+19), outline=INK, width=3)
            continue

        if not is_legacy:
            baseline = heading(block, LEFT, RIGHT, top, bottom)
        else:
            draw.rounded_rectangle((LEFT, top, RIGHT, bottom), radius=10, outline=BORDER, width=2)
            baseline = top + block["head"]
            draw.rectangle((LEFT+3, top+3, RIGHT-3, baseline), fill=SOFT)
            draw.rectangle((LEFT+2, top+4, LEFT+8, baseline), fill=SLATE)
            mid = top+block["head"]/2
            no = f"{block['number']}."
            text(LEFT+27, mid, no, 27, bold=True, align="l")
            label = block["label"] + ("（续）" if block["offset"] else "")
            text(LEFT+101, mid, label, 25, bold=True, align="l")
            for j, value in enumerate(block["prompt"]):
                text(LEFT+398, top+26+j*35, value, 24, SLATE, align="l")
            if not block["offset"]:
                text(RIGHT-23, mid, block["points"], 23, SLATE, align="r")

        step, rows = block["step"], block["rows"]
        if kind == "parts":
            for part in block["parts"]:
                print_part(part, block["size"])
        elif kind == "fill":
            for row in range(1, rows+1):
                y = baseline+row*step
                line(LEFT+30, y, RIGHT-80, y, SLATE)
        elif kind == "lines":
            for row in range(1, rows+1):
                y = baseline+row*step
                line(LEFT+24, y, RIGHT-24, y, BORDER, 2)
        elif kind == "essay":
            cell = 64
            origin = LEFT+24
            for row in range(rows):
                y = baseline+12+row*step
                height = min(step-5, cell)
                edge = origin+ESSAY_COLS*cell
                draw.rectangle((origin, y, edge, y+height), outline=BORDER, width=2)
                for col in range(1, ESSAY_COLS):
                    x = origin+col*cell
                    line(x, y, x, y+height, BORDER, 2)
                count = (block["offset"]+row+1)*ESSAY_COLS
                if count % 100 == 0 or row == rows-1:
                    text(RIGHT-24, y+height/2, str(count), 20, MUTED, align="r")
        elif kind == "grid":
            graph_grid(LEFT, RIGHT, baseline, rows, step)

    line(238, 2147, 1142, 2147)
    text(238, 2207, f"版本   {version}", 23, MUTED, align="l")
    text(1142, 2207, f"第 {index+1} 页  /  共 {len(pages)} 页", 26, SLATE, bold=True, align="r")
    return image


def pdf(paper, layout, version, pages):
    output = BytesIO()
    document = canvas.Canvas(output, pagesize=A4, pageCompression=1)
    document.setTitle(layout["title"])
    document.setAuthor("Campus")
    for index in range(len(pages)):
        image = render(paper, layout, version, pages, index)
        document.drawImage(ImageReader(image), 0, 0, width=A4[0], height=A4[1])
        document.showPage()
    document.save()
    return output.getvalue()


@lru_cache(maxsize=1)
def _qr_corners():
    """Known finder area after the printed page has been perspective-corrected."""
    sample = _code("0123456789abcdef", 0)
    offset = QR_PADDING + (QR_SIDE-sample.width)//2
    y, x = np.nonzero(np.asarray(sample) < 128)
    left, right = offset+x.min(), offset+x.max()
    top, bottom = offset+y.min(), offset+y.max()
    return np.float32([[(left, top), (right, top), (right, bottom), (left, bottom)]])


def identify(image):
    from app.scan_grading import _rectify

    source = image.convert("RGB")
    rectified = _rectify(source)
    if rectified is None:
        # Thin printed strokes and JPEG ringing occasionally resemble a
        # duplicate ArUco marker. Retry with a small blur and the same strict
        # four-marker, reprojection-error and version checks.
        smooth = cv2.GaussianBlur(np.asarray(source), (5, 5), .8)
        rectified = _rectify(Image.fromarray(smooth))
    if rectified is None:
        raise ValueError("无法校正页面，请拍全四角定位标记，保持纸张平整。")
    region = rectified.crop((QR_X-QR_PADDING, QR_Y-QR_PADDING,
                             QR_X+QR_SIDE+QR_PADDING, QR_Y+QR_SIDE+QR_PADDING))
    gray = np.asarray(region.convert("L"))
    detector = cv2.QRCodeDetector()
    for candidate in (gray, cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY+cv2.THRESH_OTSU)[1]):
        # OpenCV's finder can miss certain valid QR patterns even on pristine
        # PDF rasters. Decode from the known corners if automatic detection
        # fails. The payload still has to pass normal QR error correction.
        for decode, args in ((detector.detectAndDecode, (candidate,)),
                             (detector.decode, (candidate, _qr_corners()))):
            try:
                code = decode(*args)[0]
            except (cv2.error, UnicodeError):
                continue
            match = re.fullmatch(r"CS1:([a-fA-F0-9]{16}):([1-9]\d{0,3})", code)
            if match:
                return match[1], int(match[2])-1, rectified
    raise ValueError("未能读取答题卡二维码，请确认使用组卷配套答题卡并重新拍摄。")


def read_marks(rectified, page):
    gray = np.asarray(rectified.convert("L"))
    dy, dx = np.ogrid[-28:29, -28:29]
    inner = dx*dx+dy*dy <= 12**2
    result = {}
    for raw, circles in page["bubbles"].items():
        filled, uncertain = [], []
        for letter, (x, y) in zip("ABCD", circles):
            patch = gray[y-28:y+29, x-28:x+29]
            paper = float(np.percentile(patch, 90))
            pixels = patch[inner]
            if paper < 90:
                uncertain.append(letter)
            elif np.mean(pixels < paper*.63) >= .61:
                filled.append(letter)
            elif np.mean(pixels < paper*.82) >= .09:
                uncertain.append(letter)
        if uncertain:
            result[int(raw)] = ("", "填涂不清，请核对 " + "、".join(uncertain))
        elif not filled:
            result[int(raw)] = ("", "未填涂")
        else:
            result[int(raw)] = ("".join(filled), "")
    return result


def read(image, version, pages):
    detected, index, aligned = identify(image)
    if detected != version:
        raise ValueError("答题卡版本不符，请使用同一打印版本。")
    if not 0 <= index < len(pages):
        raise ValueError("答题卡页码不属于这份试卷。")
    return index, aligned, read_marks(aligned, pages[index])
