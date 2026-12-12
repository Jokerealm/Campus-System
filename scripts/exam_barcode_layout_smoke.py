"""Check first-page label space, layout regions, Word, and old and new printed scans."""
# ruff: noqa: E402
from io import BytesIO
import json
from pathlib import Path
import sys

from docx import Document
from docx.oxml.ns import qn
from PIL import ImageChops, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT)]
from app import paper_layout as layout, paper_sheet_word, scan_grading
from app.curriculum_data import load_catalog

VERSION = "eb91a300aaf14a70"


def check_geometry(paper, config):
    pages = layout.plan(paper, config)
    saved = json.loads(json.dumps(pages))
    panels = [panel for face in saved for panel in face.get("panels", [face])]
    for i, page in enumerate(panels):
        box = layout.barcode_box(page)
        assert bool(box) == (i == 0 and config.get("barcode", False))
        if box:
            x1, y1, x2, y2 = box
            assert (x2-x1)*25.4/200 >= 68 and (y2-y1)*25.4/200 >= 28
            assert layout.LEFT <= x1 < x2 <= layout.RIGHT
            assert 190 < y1 < y2 < page["header"]["start"]
            for area in layout.regions(page)+layout.text_regions(page):
                top, bottom = (area["y"]*scan_grading.HEIGHT,
                               (area["y"]+area["height"])*scan_grading.HEIGHT)
                assert bottom <= y1 or top >= y2
        assert page["numbers"]
        y = page["header"]["start"]
        for block in page["blocks"]:
            assert y <= block["y"]
            y = block["y"] + block["height"]
            assert y <= layout.END
        for number, circles in page["bubbles"].items():
            area = next(a for a in layout.regions(page) if a["number"] == int(number))
            assert all(area["y"] <= y/scan_grading.HEIGHT <= area["y"]+area["height"] for _, y in circles)
    return saved


def check_continuations(q):
    paper = {"title": "跨页检查", "items": [q]}
    for kind in ("lines", "blank", "fill", "grid", "essay", "parts"):
        for spacing in (7, 9, 11):
            for count in (18, 21, 28, 80):
                config = layout.defaults(paper)
                config.update(barcode=True, spacing=spacing, instructions="")
                entry = config["items"][0]
                entry.update(kind=kind, rows=count, figure_size=0, parts=[])
                if kind == "parts":
                    entry["parts"] = [{"kind": "blank", "label": "演算", "suffix": "", "rows": min(20, count-i)}
                                      for i in range(0, count, 20)]
                pages = check_geometry(paper, config)
                assert sum(b["rows"] for face in pages for p in face.get("panels", [face])
                           for b in p["blocks"]) == count
                assert all(p["numbers"] == [1] for p in pages)


def check_print(paper, config, pages):
    pdf = layout.pdf(paper, config, VERSION, pages)
    images = list(scan_grading._pages(pdf, len(pages)))
    assert len(images) == len(pages)
    for i, (image, page) in enumerate(zip(images, pages)):
        image = image.resize((scan_grading.WIDTH, scan_grading.HEIGHT))
        pen = ImageDraw.Draw(image)
        for circles in page["bubbles"].values():
            x, y = circles[2]
            pen.ellipse((x-16, y-16, x+16, y+16), fill="black")
        number, _, marks = layout.read(image, VERSION, pages)
        assert number == i and all(answer == "C" for answer, _ in marks.values())
    editable = paper_sheet_word.export(paper, {"layout": config, "pages": pages})
    doc = Document(BytesIO(editable))
    content = "".join(t.text or "" for t in doc.element.iter(qn("w:t")))
    assert content.count("条形码粘贴区") == int(config.get("barcode", False))
    assert content.count("班级") == 1
    for field in ("姓名", "学号"):
        assert content.count(field) == len(pages)
    if config.get("barcode"):
        target = doc.tables[0]
        assert target.columns[-1].width.mm >= 68 and sum(row.height.mm for row in target.rows) >= 28
    return pdf, editable


if __name__ == "__main__":
    bank = {q["id"]: q for q in load_catalog()["questions"]}
    paper = {"title": "九年级数学期末考试",
             "items": [bank["junior-math-"+n] for n in ("01", "demo-04", "demo-15", "06", "05")]}
    check_continuations(paper["items"][-1])
    config = layout.defaults(paper)
    assert config["barcode"] is False
    config["columns"] = 3
    config["items"][-1]["break_before"] = True
    ordinary = check_geometry(paper, config)
    del config["barcode"]
    legacy = check_geometry(paper, config)
    assert legacy == ordinary
    check_print(paper, config, legacy)
    config["barcode"] = True
    pages = check_geometry(paper, config)
    assert len(pages) == 2 and pages[1]["header"] == legacy[1]["header"]
    # A historical edition's stored page plan wins even after the teacher
    # switches the current layout to the exam variant.
    old = layout.render(paper, config, VERSION, legacy, 0)
    normal = layout.render(paper, {**config, "barcode": False}, VERSION, ordinary, 0)
    assert not ImageChops.difference(old, normal).getbbox()
    pdf, word = check_print(paper, config, pages)
    if "--samples" in sys.argv:
        folder = ROOT / "data" / "ui-check"
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "barcode-sheet.pdf").write_bytes(pdf)
        (folder / "word-sheet-barcode.docx").write_bytes(word)
    print("First-page label area, native Word, continuations, editor regions and PDF round trips verified.")
