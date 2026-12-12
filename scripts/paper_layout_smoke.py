"""Check printable paper-bound layouts, persistence, camera distortion and QR/OMR reading."""
from collections import Counter
from io import BytesIO
import json
from pathlib import Path
import sys

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT), str(ROOT / "scripts")]
from app import paper_layout as layout, scan_grading as scans  # noqa: E402
from app import paper_parts, teacher_papers  # noqa: E402
from app.paper_sheets import Layout, MAX_SHEET_PAGES  # noqa: E402
from scan_grading_smoke import phone_photo  # noqa: E402

VERSION = "ed15abc03f024913"
MC = {"question_type": "单项选择", "answer": "A", "options": ["A. 甲", "B. 乙"], "points": 2}
ESSAY = {"question_type": "写作题", "stem": "以成长为题写一篇不少于 800 字的作文。", "points": 35}


def geometry(paper, settings):
    pages = json.loads(json.dumps(layout.plan(paper, settings)))
    appearances, rows = [], Counter()
    panels = [p for face in pages for p in face.get("panels", [face])]
    for page in panels:
        assert page["numbers"] and page["blocks"]
        assert page["numbers"] == sorted(set(page["numbers"]))
        regions = layout.regions(page)
        assert [r["number"] for r in regions if r["number"] > 0 and "part" not in r] == page["numbers"]
        assert (regions[0]["number"] == 0) == (page is panels[0])
        for area in regions:
            assert 0 <= area["x"] < area["x"]+area["width"] <= 1
            assert 0 <= area["y"] < area["y"]+area["height"] < layout.QR_Y/scans.HEIGHT
            if area["number"] > 0:
                number = str(area["number"])
                group = settings["items"][area["number"]-1]["kind"] == "parts" and "part" not in area
                assert (area["row_height"] == 0) == (number in page["bubbles"] or group)
                for x, y in page["bubbles"].get(number, []):
                    assert area["x"] < x/scans.WIDTH < area["x"]+area["width"]
                    assert area["y"] < y/scans.HEIGHT < area["y"]+area["height"]
        top = page["header"]["start"]
        for block in page["blocks"]:
            assert top <= block["y"]
            top = block["y"] + block["height"]
            assert top <= layout.END < layout.QR_Y
            if block["kind"] == "short_fill":
                for cell in block["cells"]:
                    appearances.append(cell["number"])
                    rows[cell["number"]] += 1
            elif block["kind"] in ("choice", "matrix"):
                for cell in block["cells"]:
                    number = cell["number"]
                    circles = page["bubbles"][str(number)]
                    assert len(circles) == 4
                    for x, y in circles:
                        assert layout.LEFT < x-28 and x+28 < layout.RIGHT
                        assert block["y"] < y-28 and y+28 < top
                    appearances.append(number)
                    rows[number] += 1
            else:
                number = block["number"]
                if block["kind"] == "parts":
                    children = [r for r in regions if r["number"] == number and "part" in r]
                    assert [r["part"] for r in children] == [c["part"] for c in block["parts"]]
                    assert sum(c["rows"] for c in block["parts"]) == block["rows"]
                    for i, cell in enumerate(block["parts"]):
                        assert cell["y"] >= block["y"]+block["head"] and cell["y"]+cell["height"] <= top
                        assert layout.LEFT <= cell["x"] < cell["x"]+cell["width"] <= layout.RIGHT
                        for prev in block["parts"][:i]:
                            assert (prev["y"]+prev["height"] <= cell["y"] or
                                    prev["x"]+prev["width"] <= cell["x"])
                assert rows[number] == block["offset"]
                rows[number] += block["rows"]
                appearances.append(number)
        assert [int(b) for b in page["bubbles"]] == [
            n for n in page["numbers"] if settings["items"][n-1]["kind"] == "choice"]
    assert appearances == sorted(appearances)
    for i, item in enumerate(settings["items"], 1):
        expected = sum(p["rows"] for p in item["parts"]) if item["kind"] == "parts" else item["rows"]
        if pages[0].get("adjusted") and item["kind"] != "essay":
            assert 1 <= rows[i] <= expected
        else:
            assert rows[i] == expected
    return pages


def should_reject(image, version, pages):
    try:
        layout.read(image, version, pages)
    except ValueError as error:
        assert error.args[0]
    else:
        raise AssertionError("Expected the scanner to reject the page")


def check_parts(bank):
    for key, parts in paper_parts._templates().items():
        assert key in bank and 2 <= len(parts) <= 12 and not bank[key]["options"], key
        sample = {"title": "小题", "items": [bank[key]]}
        auto = layout.defaults(sample)
        Layout.model_validate(auto)
        assert auto["items"][0]["kind"] == "parts"
        assert auto["items"][0]["parts"] == [dict(p, style=layout.paragraph_style()) for p in parts]
        auto.update(spacing=11)
        auto["items"][0].update(font_size=16)
        geometry(sample, auto)
    for key in ("senior-history-04", "senior-history-reading-02", "senior-chinese-extension-03",
                "senior-chinese-reading-04", "senior-chinese-context-04"):
        assert layout.defaults({"title": "", "items": [bank[key]]})["items"][0]["kind"] == "lines", key
    assert layout.defaults({"title": "", "items": [bank["senior-chinese-05"]]})["items"][0]["kind"] == "essay"
    assert layout.defaults({"title": "", "items": [bank["senior-math-05"]]})["items"][0]["kind"] == "blank"
    physics = layout.defaults({"title": "", "items": [bank["senior-physics-figure-wave"]]})["items"][0]
    assert [p["kind"] for p in physics["parts"]] == ["blank"]*3
    math = layout.defaults({"title": "", "items": [bank["senior-math-06"]]})["items"][0]
    assert math["figure_size"] and [p["label"] for p in math["parts"]] == ["边长 BC", "三角形面积"]
    for subject, stem, kinds in (
        ("物理", "（1）求速度。（2）计算动能。（3）解释现象。", ["blank", "blank", "lines"]),
        ("数学", "已知 A(1, 2) 与 B(2, 3)，求直线方程。", []),
        ("化学", "现象是____，原因是____，反应式为____。", ["fill"]*3),
        ("化学", "①填入实验条件。②简述现象。③计算质量。", ["fill", "lines", "blank"]),
    ):
        q = {"question_type": "解答题", "stem": stem, "points": 10, "answer": "保密"}
        example = {"subject": subject, "title": "专项", "items": [q]}
        auto = layout.defaults(example)
        assert [p["kind"] for p in auto["items"][0]["parts"]] == kinds
        assert "保密" not in json.dumps(geometry(example, auto), ensure_ascii=False)
    assert all(not any(c in run for c in "₂⁺") for run, _, _ in layout._runs("CO₂、Fe²⁺", 31, False))


def check_grouping():
    for length in range(1, 21):
        paper = {"title": "选择题", "items": [MC]*length}
        config = layout.defaults(paper)
        page, = geometry(paper, config)
        block, = page["blocks"]
        assert block["kind"] == "matrix" and block["rows"] == (length+3)//4
        positions = [(c["col"], c["row"]) for c in block["cells"]]
        assert positions == sorted(set(positions))
        assert block["height"] <= 286 and max(r for c, r in positions) < 5
        unmarked = layout.render(paper, config, VERSION, [page], 0)
        assert set(layout.read_marks(unmarked, page).values()) == {("", "未填涂")}
    bank = {q["id"]: q for q in teacher_papers.load_catalog()["questions"]}
    image_choice = bank["junior-math-demo-11"]
    plain = {"title": "带图选择题", "items": [image_choice, MC, MC]}
    config = layout.defaults(plain)
    assert geometry(plain, config)[0]["blocks"][0]["kind"] == "matrix"
    config["items"][0]["figure_size"] = 2
    separate, group = geometry(plain, config)[0]["blocks"]
    assert separate["cells"][0]["figure"] and len(group["cells"]) == 2


def check():
    check_grouping()
    assert layout.normalized_choice({**MC, "answer": "Ｄ、ａ"}) == "AD"
    for answer in ("A,A", "E", "ACX", ""):
        assert not layout.is_choice({**MC, "answer": answer})
    assert not layout.is_choice({"answer": "B"})
    items = [
        MC, {**MC, "answer": "A、C", "question_type": "多项选择"}, MC,
        {"question_type": "计算题", "answer": "3 m", "points": 6},
        {"question_type": "填空题", "answer": "B", "points": 2},
        {"question_type": "作图题", "answer": "作图略", "points": 5},
        ESSAY, {"question_type": "续写题", "stem": "Write 80–120 words.", "points": 10},
    ]
    paper = {"items": items, "title": "综合练习"}
    settings = layout.defaults(paper)
    assert [s["kind"] for s in settings["items"]] == [
        "choice", "choice", "choice", "blank", "lines", "grid", "essay", "lines"]
    assert settings["items"][6]["rows"] * layout.ESSAY_COLS >= 800
    assert settings["items"][7]["rows"] >= 15
    # Long papers remain fully editable even when too big to print.
    catalog = teacher_papers.load_catalog()["questions"]
    for course in {q["course_id"] for q in catalog}:
        full = {"title": "学科综合卷", "items": [dict(q, points=100) for q in catalog if q["course_id"] == course]}
        assert len(geometry(full, layout.defaults(full))) <= MAX_SHEET_PAGES, course
    bank = {q["id"]: q for q in catalog}
    check_parts(bank)
    triangle, cube = bank["senior-math-06"], bank["senior-math-05"]
    printable = {"title": "演算与辅助线", "items": [MC, MC, MC, triangle, cube]}
    prefs = layout.defaults(printable)
    assert [s["figure_size"] for s in prefs["items"]] == [0, 0, 0, 2, 2]
    prefs.update(columns=3, title_size=24, instruction_size=16)
    for space in prefs["items"]:
        space.update(font_size=16)
    prefs["items"][3].update(kind="lines", rows=4, prompt="请写出计算过程。")
    prefs["items"][4].update(figure_size=3, rows=40, break_before=True)
    faces = geometry(printable, prefs)
    plan = [p for face in faces for p in face.get("panels", [face])]
    assert plan[0]["numbers"] == [1, 2, 3, 4]
    assert plan[0]["header"]["size"] == round(24 * 200 / 72)
    triangle_box = plan[0]["blocks"][-1]
    assert triangle_box["figure"]["width"] == 600
    assert triangle_box["height"] > triangle_box["head"] + 400 + triangle_box["step"]*4
    cube_parts = [b for p in plan for b in p["blocks"] if b.get("number") == 5]
    assert cube_parts[0]["figure"]["width"] == 800 and len(cube_parts) > 1
    assert all(b["offset"] and not b["figure"] for b in cube_parts[1:])
    page = layout.render(printable, prefs, VERSION, plan, 0)
    # A pupil's construction line must not affect the adjacent choice answers.
    x, y = plan[0]["bubbles"]["2"][1]
    pen = ImageDraw.Draw(page)
    pen.ellipse((x-16, y-16, x+16, y+16), fill="black")
    y = triangle_box["y"] + triangle_box["head"]
    pen.line((1155, y+85, 1155, y+334), fill="black", width=4)
    _, _, marks = layout.read(Image.open(BytesIO(phone_photo(page))), VERSION, plan)
    assert [marks[i][0] for i in range(1, 4)] == ["", "B", ""]
    prefs["items"][3].update(figure_size=0, rows=5)
    face = geometry(printable, prefs)[0]
    revised = face.get("panels", [face])[0]["blocks"][-1]
    assert not revised["figure"] and revised["height"] < triangle_box["height"]
    settings.update(columns=3)
    settings["items"][0]["break_before"] = True
    settings["items"][1]["prompt"] = "可选择多项"
    settings["items"][6].update(break_before=True, prompt="请写出标题。")
    pages = geometry(paper, settings)
    panels = [p for face in pages for p in face.get("panels", [face])]
    assert sum(7 in page["numbers"] for page in panels) >= 2
    assert all(page["numbers"][0] == 7 for page in panels if 7 in page["numbers"])
    assert "A、C" not in json.dumps(pages, ensure_ascii=False)
    # Round-trip printed PDF through PDFium instead of testing only the PIL source.
    data = layout.pdf(paper, settings, VERSION, pages)
    assert data.startswith(b"%PDF")
    decoded = []
    for i, image in enumerate(scans._pages(data, len(pages))):
        index, _, marks = layout.read(image, VERSION, pages)
        decoded.append(index)
        assert index == i and all(not answer and warning for answer, warning in marks.values())
    assert decoded == list(range(len(pages)))

    # Reuse the existing portrait phone fixture with a single A4 panel.
    pages = panels[:1]
    sheet = layout.render(paper, settings, VERSION, pages, 0)
    draw = ImageDraw.Draw(sheet)
    for number, letters, shade in [(1, "D", 23), (2, "AC", 32), (3, "B", 185)]:
        for letter in letters:
            x, y = pages[0]["bubbles"][str(number)]["ABCD".index(letter)]
            draw.ellipse((x-16, y-16, x+16, y+16), fill=(shade,)*3)
    index, _, marks = layout.read(Image.open(BytesIO(phone_photo(sheet))), VERSION, pages)
    assert index == 0 and marks[1] == ("D", "") and marks[2] == ("AC", "")
    assert marks[3][0] == "" and "不清" in marks[3][1]
    should_reject(sheet, "0000000000000000", pages)
    should_reject(sheet, VERSION, [])
    should_reject(sheet.crop((200, 200, 1450, 2150)), VERSION, pages)
    draw.rectangle((layout.QR_X, layout.QR_Y, layout.QR_X+layout.QR_SIDE, layout.QR_Y+layout.QR_SIDE), fill="white")
    should_reject(sheet, VERSION, pages)

    large = {"items": [MC]*100, "title": "长标题"*40}
    config = layout.defaults(large)
    config["instructions"] = "请按要求作答"*30
    for i, cfg in enumerate(config["items"]):
        cfg.update(prompt="请认真核对题号与填涂要求"*5, break_before=(i % 17 == 0))
        if i % 19 == 0:
            cfg.update(kind="lines", rows=80)
    for columns, spacing in ((1, 7), (2, 9), (3, 11)):
        config.update(columns=columns, spacing=spacing)
        geometry(large, config)
    print("Paper defaults, 100-item pagination, PDF, camera QR and OMR, version and marker rejection verified.")


if __name__ == "__main__":
    check()
