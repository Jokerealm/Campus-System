"""Check native, editable answer sheets. --samples writes only to data/ui-check/."""
# ruff: noqa: E402
from argparse import ArgumentParser
from io import BytesIO
import json
from pathlib import Path
import sys
from zipfile import ZipFile

from docx import Document
from docx.oxml.ns import qn

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT)]

from app import paper_layout, paper_sheet_word
from app.curriculum_data import load_catalog


def _examples():
    bank = {q["id"]: q for q in load_catalog()["questions"]}
    for name, title, prefix, ids in (
        ("math", "九年级数学综合练习", "junior-math", ("01", "demo-04", "demo-15", "06", "demo-10")),
        ("chem", "高二化学单元练习", "senior-chemistry", ("01", "demo-03", "inquiry-01", "stem-02", "stem-05", "05")),
        ("physics", "光学与实验探究", "junior-physics", ("05", "04")),
        ("essay", "高中语文写作训练", "senior-chinese", ("05",)),
    ):
        items = [bank[f"{prefix}-{suffix}"] for suffix in ids]
        paper = {"title": title, "items": items}
        layout = paper_layout.defaults(paper)
        if name == "math":
            layout["columns"] = 3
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


def _check(name, paper, edition):
    # The saved pages already contain everything needed to print a sheet. A
    # read of any answer, explanation or original stem would leak these tokens.
    for q in paper["items"]:
        q.update(answer="SECRET_KEY", analysis="SECRET_SOLUTION", stem="SECRET_STEM")
    payload = paper_sheet_word.export(paper, edition)
    with ZipFile(BytesIO(payload)) as archive:
        xml = archive.read("word/document.xml").decode()
        assert all(x not in xml for x in ("SECRET_", "二维码", "四角标记", edition["version"]))
        assert "可编辑版" in archive.read("word/footer1.xml").decode()
        assert "w:documentProtection" not in archive.read("word/settings.xml").decode()
    doc = Document(BytesIO(payload))
    text = "".join(t.text or "" for t in doc.element.iter(qn("w:t")))
    assert text.count(paper["title"]) == len(edition["pages"])
    assert sum(bool(p.paragraph_format.page_break_before) for p in doc.paragraphs) == len(edition["pages"])-1
    assert "姓名" in text and "班级" in text and "学号" in text and doc.tables
    for n in range(1, len(paper["items"])+1):
        assert f"第 {n} 题" in text
    if name == "math":
        assert len(doc.inline_shapes) == 1 and text.count("A 〇") == 3
        assert "请保留辅助线" in text and "楷体" in xml and 'w:val="right"' in xml
        assert "（2）" in text and "OD 与 AC 的长度比" in text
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
    table = doc.tables[-1]
    table.add_row().cells[0].text = "新增答题行"
    revised = BytesIO()
    doc.save(revised)
    assert Document(revised).tables[-1].rows[-1].cells[0].text == "新增答题行"
    return payload


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--samples", action="store_true")
    args = parser.parse_args()
    for name, paper, edition in _examples():
        data = _check(name, paper, edition)
        print(f"{name}: {len(edition['pages'])} planned pages, editable Word checks passed")
        if args.samples:
            folder = ROOT / "data" / "ui-check"
            folder.mkdir(parents=True, exist_ok=True)
            (folder / f"word-sheet-{name}.docx").write_bytes(data)
