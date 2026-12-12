"""Editable, non-scannable A4 and two-up A3 sheets from a saved sheet plan."""
from __future__ import annotations

from copy import deepcopy
from io import BytesIO
from itertools import groupby
import unicodedata

from docx import Document
from docx.enum.section import WD_ORIENT
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT, WD_ROW_HEIGHT_RULE, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_LEADER
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Mm, Pt, RGBColor

from app import paper_figures, paper_layout
from app.notebook_docx import clean


_PT = 72 / 200  # The saved plan uses 200 dpi pixels.
_WIDTH = (paper_layout.RIGHT - paper_layout.LEFT) * _PT
_MARGIN = (Mm(210).pt - _WIDTH) / 2
_FONTS = {"song": "宋体", "hei": "黑体", "kai": "楷体", "yahei": "微软雅黑"}
_ALIGN = {"left": WD_ALIGN_PARAGRAPH.LEFT, "center": WD_ALIGN_PARAGRAPH.CENTER,
          "right": WD_ALIGN_PARAGRAPH.RIGHT}
_INK, _SLATE, _EDGE, _PALE = "142230", "425466", "95A5B5", "ECF2F7"
SPREAD_CAPTION = "A3 双栏答题卡"


def _element(tag, **attrs):
    element = OxmlElement("w:" + tag)
    for key, value in attrs.items():
        element.set(qn("w:" + key), str(value))
    return element


def _text(p, value, size, style=None, color=_INK):
    """Use native baseline shifts so formulas remain editable in Chinese fonts."""
    style = style or {}
    if style.get("align"):
        p.alignment = _ALIGN[style["align"]]
    for i, piece in enumerate(paper_layout._SCRIPTS.split(clean(value))):
        if not piece:
            continue
        run = p.add_run(unicodedata.normalize("NFKC", piece) if i % 2 else piece)
        face = _FONTS[style.get("font", "yahei")]
        run.font.name = face
        run._r.get_or_add_rPr().rFonts.set(qn("w:eastAsia"), face)
        run.font.size = Pt(size)
        run.font.color.rgb = RGBColor.from_string(color)
        run.bold = style.get("bold", False)
        run.italic = style.get("italic", False)
        run.underline = style.get("underline", False)
        if i % 2:
            if 0x2080 <= ord(piece[0]) <= 0x208E:
                run.font.subscript = True
            else:
                run.font.superscript = True


def _space(doc, points=2):
    # Word requires a trailing paragraph after a nested table. Reuse it as
    # the separator instead of adding a second full-height blank line.
    if hasattr(doc, "_tc") and doc._tc[-2].tag == qn("w:tbl") and not len(doc._tc[-1]):
        p = doc.paragraphs[-1]
    else:
        p = doc.add_paragraph()
    p.paragraph_format.line_spacing = Pt(points)
    p.add_run().font.size = Pt(1)
    return p


def _edge(side, color=_EDGE):
    return _element(side, val="single", sz=4, color=color)


def _table(doc, widths, *, borders=(), pad=0, color=_EDGE, align=WD_TABLE_ALIGNMENT.CENTER):
    table = doc.add_table(rows=1, cols=len(widths))
    table.autofit = False
    table.alignment = align
    props = table._tbl.tblPr
    rules = _element("tblBorders")
    for edge in borders:
        rules.append(_edge(edge, color))
    props.append(rules)
    margins = _element("tblCellMar")
    for edge in ("top", "left", "bottom", "right"):
        margins.append(_element(edge, w=round(20*pad) if edge in ("left", "right") else 0, type="dxa"))
    props.append(margins)
    row = table.rows[0]
    for column, cell, width in zip(table.columns, row.cells, widths):
        column.width = cell.width = Pt(width)
    return table


def _row(row, height, *, fixed=False, shade=None):
    row.height = Pt(height)
    row.height_rule = WD_ROW_HEIGHT_RULE.EXACTLY if fixed else WD_ROW_HEIGHT_RULE.AT_LEAST
    row._tr.get_or_add_trPr().append(_element("cantSplit"))
    for cell in row.cells:
        if shade:
            cell._tc.get_or_add_tcPr().append(_element("shd", fill=shade))
        cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
    return row.cells


def _setup(doc, title, landscape):
    doc.core_properties.title = clean(title) + " · 答题卡"
    section = doc.sections[0]
    if landscape:
        section.orientation = WD_ORIENT.LANDSCAPE
    section.page_width, section.page_height = Mm(420 if landscape else 210), Mm(297)
    section.left_margin = section.right_margin = Pt(_MARGIN)
    section.top_margin, section.bottom_margin = Mm(10), Mm(15)
    section.footer_distance = Mm(8)
    normal = doc.styles["Normal"]
    normal.font.name = _FONTS["yahei"]
    normal.element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"), _FONTS["yahei"])
    normal.font.size = Pt(10)
    fmt = normal.paragraph_format
    fmt.space_before = fmt.space_after = Pt(0)
    fmt.line_spacing = 1.0
    fmt.widow_control = False
    footer = section.footer.paragraphs[0]
    footer.style = normal
    footer.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    _text(footer, "答题卡可编辑版", 9, color=_SLATE)
    footer.add_run("　")
    footer._p.append(_element("fldSimple", instr="PAGE"))
    footer.add_run(" / ")
    footer._p.append(_element("fldSimple", instr="NUMPAGES"))


def _identity(doc, box):
    labels = ("姓名", "班级", "学号")
    if not box:
        table = _table(doc, [_WIDTH/3]*3, borders=("bottom",), pad=6)
        for cell, label in zip(_row(table.rows[0], 22), labels):
            _text(cell.paragraphs[0], label, 10.5, color=_SLATE)
        return
    width = (box[2]-box[0])*_PT
    height = (box[3]-box[1])*_PT
    table = _table(doc, [_WIDTH-width-25, 25, width], pad=5)
    for index, label in enumerate(labels):
        row = table.add_row() if index else table.rows[0]
        field, _, sticker = _row(row, height/3, fixed=True)
        _text(field.paragraphs[0], label, 10.5, color=_SLATE)
        baseline = _element("tcBorders")
        baseline.append(_edge("bottom"))
        field._tc.get_or_add_tcPr().append(baseline)
        edges = _element("tcBorders")
        for side in ("left", "right", "top" if not index else "bottom" if index == 2 else None):
            if side:
                edges.append(_edge(side))
        sticker._tc.get_or_add_tcPr().append(edges)
    merged = table.cell(0, 2).merge(table.cell(2, 2))
    _text(merged.paragraphs[0], "条形码粘贴区", 11, {"align": "center"}, "9FADB9")


def _header(doc, paper, layout, new_page, page):
    top = doc.paragraphs[0] if hasattr(doc, "_tc") else doc.add_paragraph()
    top.paragraph_format.page_break_before = new_page
    if page.get("header", {}).get("compact"):
        # Reserve the same two writing spaces even for a long exam name.
        # Tab leaders remain editable without being mistaken for another
        # answer blank when this file is imported back into the system.
        stops = top.paragraph_format.tab_stops
        for start, end in ((227, 143), (119, 5)):
            stops.add_tab_stop(Pt(_WIDTH-start))
            stops.add_tab_stop(Pt(_WIDTH-end), leader=WD_TAB_LEADER.LINES)
        top.paragraph_format.line_spacing = Pt(18)
        top.paragraph_format.space_after = Pt(5)
        style = {**paper_layout.paragraph_style(title=True), **(layout.get("title_style") or {}), "align": "left"}
        title = " ".join(layout["title"].split())
        size = min(12, layout.get("title_size", 18))
        if _span(title, size, style) > _WIDTH-235:
            title = paper_layout._styled_wrap(title, paper_layout._px(size), int((_WIDTH-262)/_PT), style)[0] + "…"
        _text(top, title, size, style)
        for field in ("姓名", "学号"):
            top.add_run("\t")
            _text(top, field, 10, color=_SLATE)
            top.add_run("\t")
        return
    total = sum(q["points"] for q in paper["items"])
    _text(top, f"答题卡　　共 {len(paper['items'])} 题　　满分 {total:g} 分", 9, {"align": "center"}, _SLATE)
    title = doc.add_paragraph()
    title_style = {"bold": True, "align": "center", **(layout.get("title_style") or {})}
    size = layout.get("title_size", 18)
    title.paragraph_format.line_spacing = Pt(size*1.4)
    title.paragraph_format.space_after = Pt(3)
    _text(title, layout["title"], size, title_style)
    _identity(doc, paper_layout.barcode_box(page))
    _space(doc, 4)
    # Keep scanner-only phrases out of editable sheets, including old editions.
    note = layout.get("instructions", "").replace("，保持四角标记和二维码清晰。", "。")
    note = note.replace("请保留四角标记和二维码。", "").replace("请勿遮挡定位标记和二维码。", "").strip()
    if any(b["kind"] == "matrix" for b in page["blocks"]):
        note = note.replace("选择题请用深色笔涂满圆圈", "选择题请用深色笔涂满对应选项")
    if len(note.splitlines()) > 6:
        note = " ".join(note.split())
    if note:
        p = doc.add_paragraph()
        size = layout.get("instruction_size", 11)
        p.paragraph_format.line_spacing = Pt(size*1.36)
        p.paragraph_format.space_after = Pt(5)
        _text(p, note, size, layout.get("instruction_style"), _SLATE)


def _band(doc, infos, layout, paper, width, choice=False):
    """A heading and its optional prompts and diagram. No solution text is read."""
    partial = width*len(infos) < _WIDTH-2
    table = _table(doc, [width]*len(infos), borders=("insideV", "bottom"), pad=5,
                   align=WD_TABLE_ALIGNMENT.LEFT if partial else WD_TABLE_ALIGNMENT.CENTER)
    if partial:
        table._tbl.tblPr.append(_element("tblInd", w=100, type="dxa"))
    configs = [layout["items"][info["number"]-1] for info in infos]
    sizes = [c.get("font_size", 11) for c in configs]
    cells = _row(table.rows[0], max(sizes)+9, shade=_PALE)
    for info, cell, size in zip(infos, cells, sizes):
        p = cell.paragraphs[0]
        n = info["number"]
        label = info.get("label") or paper["items"][n-1].get("question_type", "")
        if info.get("offset"):
            label += "（续）"
        else:
            label += "　" + info["points"]
        _text(p, f"第 {n} 题", size, {"bold": True})
        p.add_run("　")
        _text(p, label, max(9, size*.86), color=_SLATE)
    if any(c.get("prompt") or info.get("figure") for c, info in zip(configs, infos)):
        cells = _row(table.add_row(), 1)
        for config, info, cell, size in zip(configs, infos, cells, sizes):
            p = cell.paragraphs[0]
            if config.get("prompt"):
                p.paragraph_format.line_spacing = Pt(size*1.34)
                _text(p, config["prompt"], size, config.get("style"), _SLATE)
            if fig := info.get("figure"):
                n = info["number"]
                data = BytesIO()
                paper_figures.draw(paper["items"][n-1], fig["width"], fig["height"]).save(data, "PNG")
                if config.get("prompt"):
                    p = cell.add_paragraph()
                p.alignment = _ALIGN["center" if choice else "right"]
                p.paragraph_format.space_after = Pt(3)
                shape = p.add_run().add_picture(data, width=Pt(min(width-12, fig["width"]*_PT)))
                shape._inline.docPr.set("descr", f"第 {n} 题作图底图")
    if choice:
        cells = _row(table.add_row(), 25)
        for cell, size in zip(cells, sizes):
            _text(cell.paragraphs[0], "A 〇　B 〇　C 〇　D 〇", min(size, width/14), {"align": "center"})
    _space(doc)


def _matrix(doc, block):
    """The frozen row/column indices also cover partial and continued groups."""
    columns = block["columns"]
    width, step = _WIDTH / columns, block["step"] * _PT
    table = _table(doc, [width]*columns)
    for row in range(block["rows"]):
        _row(table.add_row() if row else table.rows[0], step, fixed=True)
    for item in block["cells"]:
        cell = table.cell(item["row"], item["col"])
        p = cell.paragraphs[0]
        size = min(item["size"]*_PT, step*.72, width/9.6)
        p.paragraph_format.line_spacing = Pt(min(step-.5, size*1.34))
        if block["kind"] == "short_fill":
            # Literal underscores survive copying, direct editing and reimport.
            unit = paper_layout._length("_", paper_layout._px(size), False)*_PT
            blank = "_" * int(width*.76 / unit)
            _text(p, f"{item['number']}. {blank}", size, {"align": "center"})
            continue
        # Align the four marks across one-, two- and three-digit numbers.
        options = " [A] [B] [C] [D]"
        full = paper_layout._length("100" + options, paper_layout._px(size), False) * _PT
        p.paragraph_format.right_indent = Pt(max(0, (width-full)/2))
        _text(p, str(item["number"]) + options, size, {"align": "right"})
    _space(doc)


def _writing(doc, block):
    """Native ruled rows, unruled calculation space, or editable square cells."""
    kind, rows = block["kind"], block["rows"]
    step = block["step"]*_PT
    edges = ["top", "left", "bottom", "right"]
    widths = [_WIDTH]
    if kind in ("fill", "lines"):
        edges = ["bottom", "insideH"]
    elif kind != "blank":
        edges.append("insideH")
    if kind == "grid":
        step_mm = Mm(5).pt
        rows = max(1, int(rows * step / step_mm))
        step = step_mm
        widths = [step]*int(_WIDTH / step)
        edges.append("insideV")
    elif kind == "essay":
        widths = [64*_PT]*paper_layout.ESSAY_COLS + [25]
        edges.append("insideV")
    table = _table(doc, widths, borders=edges, color="BBC7D1" if kind == "grid" else _EDGE)
    cells = _row(table.rows[0], step, fixed=True)
    if kind == "essay":
        # The count belongs in the margin, never in a writable 21st square.
        edges = _element("tcBorders")
        edges.append(_edge("left"))
        for side in ("top", "right", "bottom"):
            edges.append(_element(side, val="nil"))
        cells[-1]._tc.get_or_add_tcPr().append(edges)
    template = table.rows[0]._tr
    # A large grid may exceed 1,000 cells. Clone the empty, formatted row once
    # per writing line rather than repeatedly rebuilding the entire cell list.
    for _ in range(rows-1):
        table._tbl.append(deepcopy(template))
    if kind == "essay":
        for i, row in enumerate(table.rows, 1):
            count = (block["offset"] + i)*paper_layout.ESSAY_COLS
            if count % 100 == 0 or i == rows:
                _text(row.cells[-1].paragraphs[0], str(count), 8, {"align": "center"}, _SLATE)
    _space(doc)


def _span(value, size, style):
    if not value:
        return 0
    style = style or {}
    length = paper_layout._length(value, paper_layout._px(size), style.get("bold", False), style.get("font", "yahei"))
    return length*_PT + 10


def _fill(doc, group, config):
    """Lay out paired short blanks on one line, keeping the unit after the field."""
    size = config.get("font_size", 11)
    for i in range(group[0]["rows"]):
        segments = []
        for area in group:
            width = _WIDTH/len(group)
            style = config["parts"][area["part"]-1].get("style")
            label = area["label"] if i == 0 and not area.get("titles") else ""
            if label and area.get("continued"):
                label += "（续）"
            suffix = area["suffix"] if i == area["rows"]-1 else ""
            left, right = _span(label, size, style), _span(suffix, size, style)
            if label:
                segments.append((left, label, style))
            segments.append((width-left-right, "", None))
            if suffix:
                segments.append((right, suffix, style))
        table = _table(doc, [s[0] for s in segments], pad=2)
        cells = _row(table.rows[0], group[0]["step"]*_PT)
        for cell, (_, value, style) in zip(cells, segments):
            if value:
                cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.BOTTOM
                _text(cell.paragraphs[0], value, size, style)
            else:
                edges = _element("tcBorders")
                edges.append(_edge("bottom", _SLATE))
                cell._tc.get_or_add_tcPr().append(edges)
        _space(doc)


def _parts(doc, block, config):
    for _, band in groupby(block["parts"], key=lambda area: area["y"]):
        group = list(band)
        first = group[0]
        if first["titles"] or first["kind"] != "fill":
            part = config["parts"][first["part"]-1]
            p = doc.add_paragraph()
            label = first["label"] + ("（续）" if first.get("continued") else "")
            _text(p, label, config.get("font_size", 11), part.get("style"))
        if first["kind"] == "fill":
            _fill(doc, group, config)
        else:
            _writing(doc, first)


def _panel(doc, paper, layout, page, new_page=False):
    _header(doc, paper, layout, new_page, page)
    for block in page["blocks"]:
        if block["kind"] in ("matrix", "short_fill"):
            _matrix(doc, block)
        elif block["kind"] == "choice":
            _band(doc, block["cells"], layout, paper, block["width"]*_PT, choice=True)
        else:
            _band(doc, [block], layout, paper, _WIDTH)
            if block["kind"] == "parts":
                _parts(doc, block, layout["items"][block["number"]-1])
            else:
                _writing(doc, block)
        _space(doc, 3)


def export(paper, edition) -> bytes:
    """Keep one Word page per printed side, including an unpaired A3 panel."""
    if warning := paper_layout.fit_warning(edition["pages"]):
        raise ValueError(warning)
    layout = edition["layout"]
    doc = Document()
    _setup(doc, layout["title"], bool(edition["pages"][0].get("panels")))
    for i, page in enumerate(edition["pages"]):
        if not page.get("panels"):
            _panel(doc, paper, layout, page, i > 0)
            continue
        # The middle cell reproduces both adjacent A4 margins. Native nested
        # tables keep editing on one half independent of the other half.
        _space(doc, 1).paragraph_format.page_break_before = i > 0
        spread = _table(doc, [_WIDTH, 2*_MARGIN, _WIDTH])
        spread._tbl.tblPr.append(_element("tblCaption", val=SPREAD_CAPTION))
        for col, panel in enumerate(page["panels"]):
            cell = spread.cell(0, 2*col)
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.TOP
            _panel(cell, paper, layout, panel)
    with BytesIO() as stream:
        doc.save(stream)
        return stream.getvalue()
