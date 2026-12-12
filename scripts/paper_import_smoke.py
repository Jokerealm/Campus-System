"""Import, confirm, reopen and edit a teacher-owned paper through the P2 API."""
from copy import deepcopy
from io import BytesIO
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4
from zipfile import ZipFile

from docx import Document
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT), str(ROOT / "scripts")]
from app import paper_layout, scan_grading  # noqa: E402
from app.persistence import P2SQLiteStore  # noqa: E402
from paper_sheet_workflow_smoke import SCHOOL, TEACHER, directory, ok  # noqa: E402

IMPORT = "/teacher/paper-imports"
PAPERS = "/teacher/papers"
PRIVATE = "仅教师核对的原件记号"
KEY = "先求面积后求周长"
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def uploads():
    def document(name, doc):
        data = BytesIO()
        doc.save(data)
        return name, data.getvalue(), DOCX

    paper = Document()
    paper.add_paragraph("初中数学导入练习")
    paper.add_paragraph("1. 单项选择（2.5 分）以下哪个数最大？")
    paper.add_paragraph("A. 2 B. 1 C. 3 D. 4")
    paper.add_paragraph("2. 解答题（6 分）一个长方形长 4 cm，宽 2 cm。")
    paper.add_paragraph("（1）求其面积。（2）求其周长。")
    # Uploaded embedded graphics and private header material stay in the source.
    paper.sections[0].header.paragraphs[0].text = PRIVATE
    graphic = Image.new("RGB", (260, 80), "white")
    ImageDraw.Draw(graphic).text((15, 18), "TEACHER ONLY", fill="black")
    data = BytesIO()
    graphic.save(data, "PNG")
    paper.add_picture(BytesIO(data.getvalue()))
    card = Document()
    card.add_paragraph("随堂练习答题纸")
    table = card.add_table(rows=3, cols=4)
    for row, values in zip(table.rows, [
            ["题号", "题型", "分值", "答题区域"], ["1", "单项选择", "2.5", "[A] [B] [C] [D]"],
            ["2", "解答题", "6", "（1）面积 ____ （2）周长 ____"]]):
        for cell, text in zip(row.cells, values):
            cell.text = text
    answers = f"1. D\n2. 8 cm² 和 12 cm\n解析：{KEY}"
    return {"paper": document("测试试卷.docx", paper), "card": document("测试答题卡.docx", card),
            "answers": ("教师答案.txt", answers.encode("utf-8-sig"), "text/plain")}


def student_copy(data):
    with ZipFile(BytesIO(data)) as doc:
        assert not any(name.startswith("word/media/") for name in doc.namelist())
        contents = b"".join(doc.read(name) for name in doc.namelist() if name.endswith(".xml"))
        for secret in (PRIVATE, KEY, "参考答案", "8 cm² 和 12 cm"):
            assert secret.encode() not in contents
        assert "长方形".encode() in contents and b"D. 4" in contents


def check_pdf(data, version, count):
    assert data.startswith(b"%PDF-")
    rendered = list(scan_grading._pages(data, count))
    assert len(rendered) == count
    for i, page in enumerate(rendered):
        assert paper_layout.identify(page)[:2] == (version, i)


def workflow(main, client, db_path):
    owner = main.ActorContext(TEACHER, "teacher", SCHOOL, True)
    actor = owner
    main.app.dependency_overrides[main.actor_context] = lambda: actor
    files = uploads()

    def preview(source):
        return client.post(IMPORT+"/preview", files=source)

    def save(source, draft):
        return client.post(IMPORT, files=source, data={"settings": json.dumps(draft, ensure_ascii=False)})

    def settings(source):
        parsed = ok(preview(source))
        return {"title": parsed["title"], "course_id": "junior-math", "request_id": str(uuid4()),
                "card_pages": parsed["card_pages"], "items": parsed["items"]}

    def download(path):
        response = client.get(path)
        assert response.status_code == 200, (path, response.status_code)
        assert "no-store" in response.headers["cache-control"]
        return response.content

    draft = settings(files)
    first, second = draft["items"]
    assert first["kind"] == "choice" and first["answer"] == "D"
    assert first["options"] == ["A. 2", "B. 1", "C. 3", "D. 4"]
    assert second["kind"] == "parts" and len(second["parts"]) == 2
    assert second["analysis"] == KEY
    assert draft["title"] == "初中数学导入练习" and draft["card_pages"] == 1
    assert ok(client.get(PAPERS))["items"] == []

    for slot, bad in [("paper", ("paper.txt", b"1. A")), ("card", ("sheet.docx", b"bad")),
                      ("answers", ("a.pdf", b"bad")), ("answers", ("key.exe", b"bad")),
                      ("card", ("blank.png", b""))]:
        wrong_files = {**files, slot: bad}
        assert preview(wrong_files).status_code == 422
        assert save(wrong_files, draft).status_code == 422
    assert preview({"paper": files["paper"]}).status_code == 422
    for bad in [{"items": []}, {"card_pages": 81}, {"request_id": "invalid"},
                {"items": [first, first]}, {"items": [second]}, {"items": [first]*101}]:
        assert save(files, {**draft, **bad}).status_code == 422
    for change in [{"points": 0}, {"points": 3.141}, {"answer": "E"}, {"answer": "AA"},
                   {"kind": "parts", "parts": []}, {"rows": 81}, {"number": 0}]:
        response = save(files, {**draft, "items": [{**first, **change}, second]})
        assert response.status_code == 422, (change, response.text[:160])
    assert ok(client.get(PAPERS))["items"] == []

    # The reviewed values, including a teacher's corrections, govern the new layout.
    draft.update(title="复核后数学练习")
    second["points"] = 7.25
    second["parts"][1].update(kind="blank", rows=5)
    saved = ok(save(files, draft))
    assert saved["imported"] and saved["total_points"] == 9.75 and saved["question_count"] == 2
    assert saved["card_pages"] == 1 and saved["original_card_name"] == files["card"][0]
    assert ok(save(files, draft)) == saved
    assert save(files, {**draft, "title": "同一请求不同内容"}).status_code == 409
    inconsistent = {**files, "answers": ("教师答案.txt", b"1.A", "text/plain")}
    assert save(inconsistent, draft).status_code == 409
    assert len(ok(client.get(PAPERS))["items"]) == 1
    path = PAPERS+"/"+saved["id"]
    sheet = path+"/sheet"
    main.STORE = P2SQLiteStore(db_path)
    assert ok(client.get(path)) == saved
    assert {row["slot"] for row in saved["originals"]} == set(files)
    for slot, (name, data, mime) in files.items():
        url = path+"/originals/"+slot
        response = client.get(url)
        assert response.headers["content-type"].startswith(mime)
        assert response.headers["x-content-type-options"] == "nosniff"
        assert "attachment" in response.headers["content-disposition"]
        assert download(url) == data
    assert client.get(path+"/originals/unknown").status_code == 404

    base = ok(client.get(sheet))
    style = deepcopy(base["layout"])
    assert style["items"][0]["kind"] == "choice"
    assert style["items"][1]["parts"][1]["rows"] == 5
    style["title"] = "复核后的答题纸"
    style["items"][1].update(break_before=True, prompt="写清单位")
    style["items"][1]["parts"][1].update(label="周长计算过程", rows=7)
    expected = ok(client.post(sheet+"/preview", json={"layout": style}))
    assert expected["pages"] == [{"numbers": [1]}, {"numbers": [2]}]
    assert ok(client.get(sheet)) == base
    payload = {"layout": style, "expected_version": base["version"]}
    published = ok(client.put(sheet, json=payload))
    assert published["version"] == expected["version"] != base["version"]
    assert ok(client.get(sheet))["layout"] == style
    assert download(path+"/originals/card") == files["card"][1]

    student_copy(download(path+"/word"))
    for suffix in ("/word?answers=true", "/answers.docx"):
        document = Document(BytesIO(download(path+suffix)))
        assert KEY in "\n".join(p.text for p in document.paragraphs)
    with ZipFile(BytesIO(download(sheet+".docx"))) as editable:
        text = editable.read("word/document.xml").decode()
        assert all(value in text for value in ("复核后的答题纸", "写清单位", "周长计算过程"))
        assert PRIVATE not in text and KEY not in text
    check_pdf(download(sheet+".pdf"), published["version"], 2)
    check_pdf(download(sheet+".pdf?version="+base["version"]), base["version"], 1)
    with ZipFile(BytesIO(download(path+"/package.zip"))) as bundle:
        student_copy(bundle.read("01 学生试卷.docx"))
        assert KEY in "\n".join(p.text for p in Document(BytesIO(bundle.read("02 参考答案与给分细则.docx"))).paragraphs)
        check_pdf(bundle.read("03 答题卡.pdf"), published["version"], 2)
        originals = [bundle.read(k) for k in bundle.namelist() if k.startswith("教师原件/")]
        assert len(originals) == len(files) and all(v[1] in originals for v in files.values())

    # A card containing A through D labels cannot supply a missing answer.
    without = {k: v for k, v in files.items() if k != "answers"}
    manual = settings(without)
    assert all(not q["answer"] for q in manual["items"])
    no_key = ok(save(without, manual))
    manual_path = PAPERS+"/"+no_key["id"]
    assert not no_key["items"][0]["answer"]
    assert ok(client.get(manual_path+"/sheet"))["layout"]["items"][0]["kind"] == "choice"
    assert client.get(manual_path+"/originals/answers").status_code == 404
    student_copy(download(manual_path+"/word"))
    assert "教师评阅" in "\n".join(p.text for p in Document(BytesIO(download(manual_path+"/answers.docx"))).paragraphs)

    # Only an explicit choice can put a Word picture back on a newly generated paper.
    candidates = ok(preview(files))["figures"]
    assert len(candidates) == 1 and candidates[0]["source"] == "paper"
    image_draft = settings(files)
    image_draft["items"][1]["figure_id"] = "f"*16
    assert save(files, image_draft).status_code == 422
    image_draft["items"][1]["figure_id"] = candidates[0]["id"]
    image_path = PAPERS+"/"+ok(save(files, image_draft))["id"]
    assert ok(client.get(image_path+"/sheet"))["figures"] == [False, True]
    for suffix in ("/word", "/sheet.docx"):
        assert len(Document(BytesIO(download(image_path+suffix))).inline_shapes) == 1

    raw = BytesIO()
    Image.new("RGB", (900, 1200), "white").save(raw, "PNG")
    scanned = {**files, "card": ("blank.png", raw.getvalue(), "image/png")}
    thumb = client.post(IMPORT+"/card-preview?page=1", files={"card": scanned["card"]})
    assert thumb.status_code == 200 and Image.open(BytesIO(thumb.content)).format == "PNG"
    assert client.post(IMPORT+"/card-preview?page=2", files={"card": scanned["card"]}).status_code == 422
    zone = dict(first=1, last=1, page=1, ax=.25, ay=.25, dx=.7, dy=.25)
    read_grid = {**draft, "request_id": str(uuid4()), "original_zones": [zone]}
    assert save(files, read_grid).status_code == 422
    assert save(scanned, {**read_grid, "card_pages": 2}).status_code == 422
    for areas in ([zone, zone], [{**zone, "page": 2}], [{**zone, "last": 2, "dy": .5}],
                  [{**zone, "dx": .24}], [{**zone, "dy": .5}]):
        assert save(scanned, {**read_grid, "original_zones": areas}).status_code == 422
    grid_paper = ok(save(scanned, read_grid))
    assert grid_paper["calibrated"] and grid_paper["original_zones"] == [zone]

    urls = [path+suffix for suffix in ("", "/word", "/word?answers=true", "/answers.docx", "/package.zip",
                                       "/sheet", "/sheet.pdf", "/sheet.docx", "/originals/answers",
                                       "/originals/paper", "/originals/card")]
    for actor in (main.ActorContext("teacher_2", "teacher", SCHOOL, True),
                  main.ActorContext(TEACHER, "teacher", "other_school", True)):
        assert ok(client.get(PAPERS))["items"] == []
        assert all(client.get(url).status_code == 404 for url in urls)
        assert client.put(sheet, json=payload).status_code == 404
        # A request ID is only meaningful within its teacher and school.
        other = ok(save(files, draft))
        assert other["id"] != saved["id"] and client.get(path).status_code == 404
    for role in ("student", "parent", "school", "service"):
        actor = main.ActorContext(TEACHER, role, SCHOOL, True)
        assert preview(files).status_code == save(files, draft).status_code == 403
        assert client.post(IMPORT+"/card-preview", files={"card": scanned["card"]}).status_code == 403
        assert all(client.get(url).status_code == 403 for url in urls)
        assert client.put(sheet, json=payload).status_code == 403
    actor = owner
    assert {p["id"] for p in ok(client.get(PAPERS))["items"]} == {
        saved["id"], no_key["id"], image_path.split("/")[-1], grid_paper["id"],
    }
    assert ok(client.get(sheet)) == published


def check(db_path):
    with patch.dict(os.environ, {"CAMPUS_P2_SQLITE_PATH": str(db_path)}):
        from app import main
    with patch.object(main, "P2_DB_PATH", db_path), patch.object(main, "STORE", P2SQLiteStore(db_path)), \
         patch.object(main, "_load_identity_directory", side_effect=directory), \
         patch.dict(main.app.dependency_overrides), TestClient(main.app) as client:
        workflow(main, client, db_path)


if __name__ == "__main__":
    with TemporaryDirectory() as folder:
        check(Path(folder)/"imports.sqlite")
    print("Paper imports, originals, ownership, retries, exports, revisions and manual grading verified.")
