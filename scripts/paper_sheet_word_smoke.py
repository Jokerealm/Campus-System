"""Check native, editable answer sheets. --samples writes only to data/ui-check/."""
# ruff: noqa: E402
from argparse import ArgumentParser
from io import BytesIO
import json
from pathlib import Path
import re
import sys
from zipfile import ZipFile

from docx import Document
from docx.enum.section import WD_ORIENT
from docx.oxml.ns import qn

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT)]

from app import paper_import_parser, paper_layout, paper_sheet_word
from app.curriculum_data import load_catalog


def _examples():
    bank = {q["id"]: q for q in load_catalog()["questions"]}
    for name, title, prefix, ids in (
        ("math", "九年级数学综合练习", "junior-math", ("01", "demo-04", "demo-15", "06", "demo-10")),
        ("chem", "高二化学单元练习", "senior-chemistry", ("01", "demo-03", "inquiry-01", "stem-02", "stem-05", "05")),
        ("physics", "光学与实验探究", "junior-physics", ("05", "04")),
        ("essay", "高中语文写作训练", "senior-chinese", ("05",)),
    ):
        items = [dict(bank[f"{prefix}-{suffix}"]) for suffix in ids]
        paper = {"title": title, "items": items}
        layout = paper_layout.defaults(paper)
        if name == "math":
            layout["columns"] = 3
            layout["items"][0]["prompt"] = "请填涂一个选项。"
            layout["items"][3].update(prompt="请保留辅助线，写出证明过程。", font_size=12)
            layout["items"][3]["style"].update(font="kai", italic=True, align="right")
            layout["items"][4]["break_before"] = True
        if name == "chem":
            layout["title_style"].update(font="hei", bold=True, align="center")
            layout["title_size"] = 21
            layout["instructions"] = "计算结果请写在相应的横线上。"
            layout["instruction_style"].update(font="song", underline=True)
            layout["items"][2]["parts"][0]["style"].update(font="kai", bold=True, align="center")
        if name == "physics":
            # Historical layouts may not contain explicit type styles.
            layout.pop("title_style", None)
            layout.pop("instruction_style", None)
            for config in layout["items"]:
                config.pop("style", None)
        pages = paper_layout.plan(paper, layout)
        # JSON round-trip models the immutable edition as retrieved from storage.
        edition = json.loads(json.dumps({"layout": layout, "pages": pages, "version": "abcdef1234567890"}))
        yield name, paper, edition
    for n in (2, 3, 4):
        yield f"matrix-{n}", *_matrix_example(n)
    # Both panels contain a change of response type. A matrix after a
    # handwritten area must not be mistaken for part of the preceding answer.
    choice = bank["junior-math-01"]
    fill = {"question_type": "填空题", "points": 2, "stem": "计算。", "answer": "3"}
    items = [choice]*13 + [fill]*7 + [bank["junior-math-06"]] + [choice]*6 + [fill]*4
    paper = {"title": "数学单元测验", "items": [dict(q) for q in items]}
    layout = paper_layout.defaults(paper)
    layout.update(columns=2, paper_size="A3")
    layout["items"][12]["prompt"] = "请将选项涂满。"
    layout["items"][20]["break_before"] = True
    pages = paper_layout.plan(paper, layout)
    assert len(pages) == 1 and len(pages[0]["panels"]) == 2
    yield "mixed", paper, {"layout": layout, "pages": pages, "version": "abc123"}
    for size in ("A4", "A3"):
        yield "packed-"+size, *_packed_example(size)


def _matrix_example(panels):
    """Use manual panel breaks, including a short last column and an odd spread."""
    question = {"question_type": "单项选择", "options": list("ABCD"), "points": 1, "answer": "B"}
    paper = {"title": "综合能力测试", "items": [dict(question) for _ in range(100)]}
    layout = paper_layout.defaults(paper)
    layout.update(columns=4, barcode=True, paper_size="A4" if panels == 2 else "A3")
    for index in {2: (47,), 3: (37, 82), 4: (19, 48, 80)}[panels]:
        layout["items"][index]["break_before"] = True
    pages = paper_layout.plan(paper, layout)
    edition = {"layout": layout, "pages": pages, "version": "abcd1234"}
    assert len(pages) == 2 and len(_panels(edition)) == panels
    assert all(block["kind"] == "matrix" for page in _panels(edition) for block in page["blocks"])
    return paper, edition


def _packed_example(size):
    count = 2 if size == "A4" else 4
    paper = {"title": "阅读与写作", "items": [{"question_type": "简答题", "points": 20} for _ in range(count)]}
    layout = paper_layout.defaults(paper)
    layout.update(paper_size=size)
    for i, item in enumerate(layout["items"]):
        item.update(kind="lines", rows=34 if i else 30)
    pages = paper_layout.plan(paper, layout)
    edition = {"layout": layout, "pages": pages, "version": "abcdef12"}
    assert len(pages) == 2 and pages[0].get("adjusted")
    assert all(b["step"] == 51 for p in _panels(edition) for b in p["blocks"])
    return paper, edition


def _panels(edition):
    return [panel for page in edition["pages"] for panel in page.get("panels", [page])]


def _check_overflow():
    for size, count in (("A4", 3), ("A3", 5)):
        paper = {"title": "分面检查", "items": [{"question_type": "简答题", "points": 5} for _ in range(count)]}
        layout = paper_layout.defaults(paper)
        layout["paper_size"] = size
        for item in layout["items"][1:]:
            item["break_before"] = True
        pages = paper_layout.plan(paper, layout)
        warning = paper_layout.fit_warning(pages)
        assert warning
        try:
            paper_sheet_word.export(paper, {"layout": layout, "pages": pages})
        except ValueError as err:
            assert str(err) == warning
        else:
            raise AssertionError(f"{size} 切分为超过两面，应先调整版式")


def _check_matrix(doc, blocks):
    expected = [b for b in blocks if b["kind"] in ("matrix", "short_fill")]
    tables = [t for t in doc.element.iter(qn("w:tbl"))
              if t.xpath("./w:tr/w:tc/w:p/w:r/w:t[contains(., '[A]') or contains(., '. ___')]")]
    assert len(tables) == len(expected)
    for table, block in zip(tables, expected):
        assert not table.xpath("./w:tblPr/w:tblBorders/*")
        rows = table.xpath("./w:tr")
        assert len(rows) == block["rows"]
        for row in rows:
            h = row.xpath("./w:trPr/w:trHeight")[0]
            assert h.get(qn("w:hRule")) == "exact"
            assert abs(int(h.get(qn("w:val")))/20 - block["step"]*72/200) < .05
        for cell in block["cells"]:
            tc = rows[cell["row"]].xpath("./w:tc")[cell["col"]]
            value = "".join(t.text or "" for t in tc.iter(qn("w:t")))
            if block["kind"] == "short_fill":
                assert re.fullmatch(rf"{cell['number']}\. _{{8,}}", value)
            else:
                assert value == f"{cell['number']} [A] [B] [C] [D]"


def _check_import(payload, edition):
    parser = paper_import_parser
    body, pages = parser._word(payload)
    assert pages == len(edition["pages"])
    lines = parser._card_lines(parser._word_text(body, []))
    records = parser._numbered(lines, "答题卡", [])
    configs = edition["layout"]["items"]
    assert sorted(records) == list(range(1, len(configs)+1))
    for n, (content, _, _) in records.items():
        assert bool(parser._BUBBLES.search(content)) == (configs[n-1]["kind"] == "choice")
    for page in _panels(edition):
        for block in page["blocks"]:
            if block["kind"] == "short_fill":
                for cell in block["cells"]:
                    assert parser._area(records[cell["number"]][0], "blank", 3) == ("fill", 1)


def _check(name, paper, edition):
    # The saved pages already contain everything needed to print a sheet. A
    # read of any answer, explanation or original stem would leak these tokens.
    for q in paper["items"]:
        q.update(answer="SECRET_KEY", analysis="SECRET_SOLUTION", stem="SECRET_STEM")
    payload = paper_sheet_word.export(paper, edition)
    _check_import(payload, edition)
    with ZipFile(BytesIO(payload)) as archive:
        xml = archive.read("word/document.xml").decode()
        assert all(x not in xml for x in ("SECRET_", "二维码", "四角标记", edition["version"]))
        assert "可编辑版" in archive.read("word/footer1.xml").decode()
        assert "w:documentProtection" not in archive.read("word/settings.xml").decode()
    doc = Document(BytesIO(payload))
    text = "".join(t.text or "" for t in doc.element.iter(qn("w:t")))
    panels = _panels(edition)
    assert text.count(paper["title"]) == len(panels)
    assert text.count("姓名") == text.count("学号") == len(panels)
    assert text.count("条形码粘贴区") == sum(bool(p.get("header", {}).get("barcode_box")) for p in panels)
    section = doc.sections[0]
    wide = bool(edition["pages"][0].get("panels"))
    assert (section.orientation == WD_ORIENT.LANDSCAPE) == wide
    assert abs(section.page_width.mm - (420 if wide else 210)) < .1
    assert abs(section.page_height.mm - 297) < .1
    if wide:
        assert len(doc.tables) == len(edition["pages"])
        for page, spread in zip(edition["pages"], doc.tables):
            assert len(spread.columns) == 3 and len(spread.rows) == 1
            assert not spread.cell(0, 1).tables
            assert bool(spread.cell(0, 2).tables) == (len(page["panels"]) == 2)
    assert sum(bool(p.paragraph_format.page_break_before) for p in doc.paragraphs) == len(edition["pages"])-1
    assert text.count("班级") == sum(not p["header"].get("compact") for p in panels)
    assert doc.tables
    blocks = [b for page in panels for b in page["blocks"]]
    _check_matrix(doc, blocks)
    compact = {c["number"] for b in blocks if b["kind"] == "matrix" for c in b["cells"]}
    blanks = {c["number"] for b in blocks if b["kind"] == "short_fill" for c in b["cells"]}
    for n in set(range(1, len(paper["items"])+1))-compact-blanks:
        assert f"第 {n} 题" in text
    if name == "math":
        assert len(doc.inline_shapes) == 1 and text.count("A 〇") == 1 and compact == {2, 3}
        assert "请填涂一个选项。" in text
        assert "请保留辅助线" in text and "楷体" in xml and 'w:val="right"' in xml
        assert "（2）" in text and "OD 与 AC 的长度比" in text
    if name == "mixed":
        assert len(doc.inline_shapes) == 1 and text.count("A 〇") == 1
        assert compact == set(range(1, 13)) | set(range(22, 28))
        assert blanks == set(range(14, 21)) | set(range(28, 32))
    if name == "chem":
        assert not doc.inline_shapes and "mol/(L·s)" in text and "mol/L" in text
        assert all(s in xml for s in ('w:val="subscript"', 'w:val="superscript"', "黑体", "宋体", "楷体"))
        assert any(len(t.columns) == 6 for t in doc.tables)
    if name == "physics":
        assert len(doc.inline_shapes) == 1 and any(len(t.columns) >= 30 for t in doc.tables)
    if name == "essay":
        rows = sum(len(t.rows) for t in doc.tables if len(t.columns) == paper_layout.ESSAY_COLS+1)
        assert rows == edition["layout"]["items"][0]["rows"]
        assert "（续）" in text and "800" in text and not doc.inline_shapes
    # Verify a teacher can change a real table cell and add a row.
    table = doc.tables[0].cell(0, 0).tables[-1] if wide else doc.tables[-1]
    table.add_row().cells[0].text = "新增答题行"
    revised = BytesIO()
    doc.save(revised)
    opened = Document(revised)
    changed = opened.tables[0].cell(0, 0).tables[-1] if wide else opened.tables[-1]
    assert changed.rows[-1].cells[0].text == "新增答题行"
    return payload


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--samples", action="store_true")
    args = parser.parse_args()
    _check_overflow()
    for name, paper, edition in _examples():
        data = _check(name, paper, edition)
        print(f"{name}: {len(edition['pages'])} planned pages, editable Word checks passed")
        if args.samples:
            folder = ROOT / "data" / "ui-check"
            folder.mkdir(parents=True, exist_ok=True)
            (folder / f"word-sheet-{name}.docx").write_bytes(data)
