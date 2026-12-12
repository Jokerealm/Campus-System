"""Local, in-memory checks of Word, PDF, OCR and conservative key alignment."""
from io import BytesIO
from pathlib import Path
import sys
from unittest.mock import patch
from zipfile import ZipFile, ZIP_DEFLATED

from docx import Document
from PIL import Image, ImageDraw, ImageFont
from reportlab.pdfgen import canvas

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT)]
from app import paper_import_parser as parser, paper_layout, paper_sheet_word, teacher_papers  # noqa: E402
from app.paper_rubrics import answer_notes  # noqa: E402
from app.paper_sheets import Part  # noqa: E402


def word(*lines, table=None):
    document = Document()
    for line in lines:
        document.add_paragraph(line)
    if table:
        output = document.add_table(rows=len(table), cols=len(table[0]))
        for row, values in zip(output.rows, table):
            for cell, value in zip(row.cells, values):
                cell.text = value
    data = BytesIO()
    document.save(data)
    return "测试.docx", data.getvalue()


def forms():
    paper = word("九年级数学", "一、选择题（每小题 2.5 分）", "1. 最小的数是？",
                 "A. 3 B. 2 C. 1 D. 0", "2、选择偶数。 A. 2 B. 3 C. 5 D. 9",
                 "二、解答题", "4. 已知四边形 A、B、C、D 的坐标。", "（1）求面积。", "（2）作图。")
    card = word(table=[["题号", "题型", "分值", "作答区"], ["1", "选择题", "2.5", "[A] [B] [C] [D]"],
                       ["2", "选择题", "2.5", "A ○ B ○ C ○ D ○"], ["4", "解答题", "8", "（1）面积 ____ （2）作图"]])
    result = parser.parse(paper, card)
    assert [q["number"] for q in result["items"]] == [1, 2, 4]
    assert all(not q["answer"] for q in result["items"])
    a, b, c = result["items"]
    assert a["points"] == b["points"] == 2.5 and a["options"][-1] == "D. 0"
    assert c["points"] == 8 and not c["options"] and c["kind"] == "parts"
    assert [Part.model_validate(t).kind for t in c["parts"]] == ["fill", "grid"]
    assert result["card_pages"] == 1 and "作图" in result["card_text"]
    table_key = word(table=[["题号", "1", "2", "4"], ["答案", "D", "", "面积为 4"], ["解析", "", "", "详见图"]])
    rows = parser.parse(paper, card, table_key)["items"]
    assert [q["answer"] for q in rows] == ["D", "", "面积为 4"]
    assert rows[-1]["analysis"] == "详见图"
    scored = word(table=[["题号", "答案", "评分细则", "解析"], ["4", "面积为 4", "公式和计算各占一半", "详见图"]])
    scored_row = parser.parse(paper, card, scored)["items"][-1]
    assert scored_row["answer"] == "面积为 4"
    assert "公式和计算各占一半" in scored_row["analysis"] and "详见图" in scored_row["analysis"]
    for value in ("1.D 2.A", "1-2 DA", "1、D\n2、A", "1 D\n2 A"):
        keys = parser.parse(paper, card, ("答案.txt", value.encode("utf-8-sig")))["items"]
        assert [q["answer"] for q in keys] == ["D", "A", ""]
    numbered = word("数学", "第 6 题 解答题（4 分）求值。", "【答案】3", "【解析】略。")
    conflict = parser.parse(numbered, word("第 6 题 5 分"), ("答案.txt", "6. 9".encode()))
    assert not conflict["items"][0]["answer"]
    assert any("答案不一致" in w for w in conflict["warnings"])
    assert any("分值不一致" in w for w in conflict["warnings"])
    blank = parser.parse(word("空卷"), word("空卡"))
    assert not blank["items"] and blank["warnings"]


def exports():
    # Use both answer export paths, including a fraction, a multi-select, a
    # drawing, and mathematical point labels that can look like choice letters.
    bank = teacher_papers.question_bank("junior-math")["questions"]
    ids = ["junior-math-01", "junior-math-02", "junior-math-inquiry-03", "junior-math-inquiry-05"]
    items = [dict(next(q for q in bank if q["id"] == k)) for k in ids]
    items[0]["points"] = 1.25
    items.append(next(q for q in teacher_papers.question_bank("senior-math")["questions"]
                      if q["question_type"] == "多项选择"))
    paper = {"stage": "初中", "subject": "math", "title": "数学单元复习", "items": items,
             "question_count": len(items), "total_points": sum(q["points"] for q in items)}
    layout = paper_layout.defaults(paper)
    layout["items"][2]["break_before"] = True
    pages = paper_layout.plan(paper, layout)
    card = ("答题卡.docx", paper_sheet_word.export(paper, {"pages": pages, "layout": layout}))
    teacher = ("教师卷.docx", teacher_papers.export_word(paper, answers=True))
    student = ("学生卷.docx", teacher_papers.export_word(paper, answers=False))
    key = ("参考答案.docx", teacher_papers.export_answers(paper))
    assert all(not q["answer"] for q in parser.parse(student, card)["items"])
    for source, separate in [(teacher, None), (student, key), (student, teacher)]:
        result = parser.parse(source, card, separate)
        assert result["title"] == paper["title"] and len(result["items"]) == len(items)
        assert result["card_pages"] == len(pages)
        for n, (original, actual) in enumerate(zip(items, result["items"]), 1):
            assert actual["number"] == n and actual["points"] == original["points"]
            assert actual["question_type"] == original["question_type"]
            assert actual["answer"] == answer_notes(original)[0].replace("、", "" if original["options"] else "、")
            assert actual["analysis"] and actual["options"] == original["options"]
            assert actual["kind"] == layout["items"][n-1]["kind"]


def examples():
    docs = sorted((ROOT/"examples"/"demo_inputs").glob("*.docx"))
    assert len(docs) >= 2
    for f in docs:
        if "北京" in f.name:
            count, total, key = 28, 100, "DDCACCBB"
        elif "上海" in f.name:
            count, total, key = 25, 150, "ABDDCB"
        else:
            continue
        card = word("答题卡", *(f"第 {n} 题" for n in range(1, count+1)))
        result = parser.parse((f.name, f.read_bytes()), card)
        rows = result["items"]
        assert [q["number"] for q in rows] == list(range(1, count+1))
        assert sum(q["points"] for q in rows) == total
        assert "".join(q["answer"] for q in rows[:len(key)]) == key
        assert all(len(q["options"]) == 4 for q in rows[:len(key)])
        assert all(q["analysis"] and q["answer"] for q in rows)
        assert all("【分析】" not in q["stem"] and "声明：" not in q["answer"] for q in rows)
        assert any(q["kind"] == "parts" for q in rows)
        if count == 28:
            assert "157" in rows[15]["answer"] and "12.5" in rows[22]["answer"]
        # Reflow the imported questions with no hand-tuned spaces. The teacher
        # supplied only numbered slots, so the sizes come from the estimates.
        paper = {"title": f.stem, "subject": "数学", "items": [
            {**q, "import_space": {k: q[k] for k in ("kind", "rows", "parts")}} for q in rows
        ]}
        config = paper_layout.defaults(paper)
        config["barcode"] = True
        sides = paper_layout.plan(paper, config)
        assert len(sides) == 2 and all(s.get("panels") for s in sides)
        assert sorted({n for s in sides for n in s["numbers"]}) == list(range(1, count+1))
        print(f"{f.stem}  {count} 题  {total} 分")


def documents():
    def pdf(*lines):
        data = BytesIO()
        out = canvas.Canvas(data)
        for line in lines:
            out.drawString(50, 800, line)
            out.showPage()
        out.save()
        return "test.pdf", data.getvalue()

    with patch.object(parser.photo_recognition, "read_photo_text", side_effect=AssertionError):
        paper = pdf("1. Which? A. cat B. dog C. bird D. cow", "2. What color?")
        card = pdf("1. [A] [B] [C] [D]", "2. _____")
        result = parser.parse(paper, card, ("a.TXT", b"1. C\n2. green"))
        assert [q["answer"] for q in result["items"]] == ["C", "green"]
        assert result["card_pages"] == 2 and result["items"][1]["kind"] == "fill"

    def photo(format):
        image = Image.new("RGB", (1400, 700), "white")
        draw = ImageDraw.Draw(image)
        font = ImageFont.truetype(paper_layout._font_path(False), 48)
        for k, line in enumerate(["数学练习卷", "第 1 题 （3 分） 求面积。", "第 2 题 （4 分） 求边长。"]):
            draw.text((120, 60+120*k), line, font=font, fill="black")
        data = BytesIO()
        image.save(data, format=format)
        return "p."+format, data.getvalue()

    with patch.object(parser.photo_recognition, "read_photo_text", return_value=""):
        for name in ("JPEG", "PNG", "WEBP"):
            item = photo(name)
            assert parser.validate(*item) == "."+name.lower()
            result = parser.parse(item, pdf(""))
            assert not result["items"] and any("OCR" in w and "原件" in w for w in result["warnings"])
    with patch.object(parser.photo_recognition, "read_photo_text",
                      side_effect=["第 1 题 （3 分） 求值", "第 1 题 ____", "1. 5"]) as read:
        result = parser.parse(pdf(""), photo("PNG"), photo("JPEG"))
        assert read.call_count == 3 and result["items"][0]["answer"] == "5"
        assert result["items"][0]["points"] == 3
    # Real local recognizer is optional on offline servers without OCR language data.
    live = parser.parse(photo("PNG"), word("第 1 题", "第 2 题"))
    print("Local OCR:", [(q["number"], q["stem"][:10]) for q in live["items"]], live["warnings"])


def errors():
    def archive(extra, content):
        data = BytesIO()
        with ZipFile(data, "w", ZIP_DEFLATED) as z:
            z.writestr("[Content_Types].xml", "<Types/>")
            z.writestr("word/document.xml", content)
            z.writestr(extra, "ignored")
        return data.getvalue()

    xml = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>'
    for entry in [("a.doc", b"bad"), ("a.docx", b"not word"), ("a.pdf", b"%PDF-broken"),
                  ("a.png", b"invalid"), ("a.jpg", b""), ("a.txt", b"\0\0"),
                  ("a.docx", archive("word/vbaProject.bin", xml)),
                  ("a.docx", archive("../outside", xml)),
                  ("a.docx", archive("word/a", '<!DOCTYPE data [<!ENTITY x "x">]>'+xml))]:
        try:
            parser.validate(*entry)
        except ValueError as exc:
            assert "请" in str(exc) or "Word" in str(exc) or "答案" in str(exc)
        else:
            raise AssertionError(entry[0])


if __name__ == "__main__":
    forms()
    exports()
    examples()
    documents()
    errors()
    print("paper_import_parser_smoke ok")
