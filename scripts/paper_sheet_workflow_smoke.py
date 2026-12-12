"""Compose, print, revise, photograph and publish a paper against the full P2 API."""
from copy import deepcopy
from io import BytesIO
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from zipfile import ZipFile
import sys

from docx import Document
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT), str(ROOT / "scripts")]
from app import paper_layout as layout, scan_grading as scans  # noqa: E402
from app.persistence import P2SQLiteStore  # noqa: E402
from scan_grading_smoke import image_bytes  # noqa: E402

SCHOOL = "test_school"
TEACHER = "teacher_1"
CLASS = "class_1"
STUDENTS = ["s1", "s2"]


def directory():
    # Same roster in two schools: the authorization tests must rely on
    # ownership of the paper and scans, not on a missing class.
    people = []
    schools = []
    for school in (SCHOOL, "other_school"):
        schools.append({"tenant_id": school, "classes": [{"id": CLASS, "name": "一班"}]})
        for role, ids in (("teacher", [TEACHER, "teacher_2"]), ("student", STUDENTS)):
            people.extend({"role": role, "actor_id": actor, "tenant_id": school, "class_ids": [CLASS]}
                          for actor in ids)
    return {"tenants": schools, "users": people}, "mock", True


def ok(response):
    assert response.status_code == 200, response.text
    return response.json()["data"]


def photos_of_printed_copy(content, sheet, responses):
    # Start from the bytes returned by the download route, not a fresh layout.
    printed = list(scans._pages(content, 8))
    assert len(printed) == len(sheet["pages"])
    images = []
    for image, page in zip(printed, sheet["pages"]):
        image = image.resize((scans.WIDTH, scans.HEIGHT), Image.Resampling.LANCZOS)
        pen = ImageDraw.Draw(image)
        for number, bubbles in page["bubbles"].items():
            for letter in responses.get(int(number), ""):
                x, y = bubbles["ABCD".index(letter)]
                pen.ellipse((x-16, y-16, x+16, y+16), fill=(18, 22, 28))
        images.append(image)
    return images


def workflow(main, client, db_path):
    owner = main.ActorContext(TEACHER, "teacher", SCHOOL, True)
    strangers = [main.ActorContext("teacher_2", "teacher", SCHOOL, True),
                 main.ActorContext(TEACHER, "teacher", "other_school", True)]
    actor = owner
    main.app.dependency_overrides[main.actor_context] = lambda: actor
    papers, scans_url = "/teacher/papers", "/teacher/scans"
    course = "senior-math"
    questions = ok(client.get("/teacher/paper-bank", params={"course_id": course}))["questions"]

    def pick(kind):
        return next(q for q in questions if q["question_type"] == kind)

    chosen = [pick("单项选择"), pick("解答题"), pick("多项选择")]
    keys = [layout.normalized_choice(q) for q in chosen]
    assert len(keys[0]) == 1 and not keys[1] and len(keys[2]) >= 2
    points = [2.5, 7, 4]
    paper = ok(client.post(papers, json={
        "course_id": course, "title": "课堂测评",
        "items": [{"question_id": q["id"], "points": p} for q, p in zip(chosen, points)]
    }))
    pid = paper["id"]
    path = f"{papers}/{pid}"
    sheet = path + "/sheet"
    initial = ok(client.get(sheet))
    assert initial["layout"] == initial["defaults"]
    assert initial["paper_size"] == "A4" and not initial["fit_warning"]
    assert initial["layout"]["columns"] == 4
    assert len(initial["figures"]) == len(chosen)
    assert [r["number"] for r in initial["regions"][0]] == [0, -1, 1, 2, 3]
    assert initial["layout"]["title_size"] == 18
    assert [item["kind"] for item in initial["layout"]["items"]] == ["choice", "blank", "choice"]
    assert initial["pages"] == [{"numbers": [1, 2, 3]}]
    marking_copy = Document(BytesIO(client.get(path + "/answers.docx").content))
    assert "参考答案与给分细则" in [p.text for p in marking_copy.paragraphs]
    assert marking_copy.tables
    old_layout = deepcopy(initial["layout"])
    old_layout.update(title="第一次印刷", columns=3, title_size=22, instruction_size=12)
    old_layout["items"][0].update(font_size=14)
    old_layout["items"][1].update(rows=5, prompt="列出主要步骤。", break_before=True)
    preview = ok(client.post(sheet + "/preview", json={"layout": old_layout}))
    assert preview["pages"] == [{"numbers": [1]}, {"numbers": [2, 3]}]
    assert preview["figures"] == initial["figures"] and len(preview["regions"]) == 2
    assert preview["version"] != initial["version"] and ok(client.get(sheet)) == initial
    assert client.get(sheet + ".pdf", params={"version": preview["version"]}).status_code == 404
    thumb = client.post(sheet + "/preview/1", json={"layout": old_layout})
    assert thumb.status_code == 200 and Image.open(BytesIO(thumb.content)).format == "JPEG"
    assert client.post(sheet + "/preview/2", json={"layout": old_layout}).status_code == 404
    # A forced A4 sheet cannot silently lose answers or produce a third side.
    oversized = deepcopy(old_layout)
    oversized["paper_size"] = "A4"
    oversized["items"][1]["rows"] = 80
    draft = ok(client.post(sheet + "/preview", json={"layout": oversized}))
    assert len(draft["pages"]) > 2 and draft["fit_warning"] and draft["pages"][-1]["numbers"][-1] == 3
    refused = client.put(sheet, json={"expected_version": initial["version"], "layout": oversized})
    assert refused.status_code == 422 and "一张纸" in refused.text
    assert ok(client.get(sheet)) == initial
    oversized["paper_size"] = "auto"
    fitted = ok(client.post(sheet + "/preview", json={"layout": oversized}))
    assert len(fitted["pages"]) == 2 and fitted["paper_size"] == "A3" and not fitted["fit_warning"]
    for change in ({"title_size": 25}, {"instruction_size": 8}):
        assert client.post(sheet + "/preview", json={"layout": {**old_layout, **change}}).status_code == 422
    for index, change in [(0, {"kind": "lines"}), (1, {"kind": "choice"}), (0, {"rows": 4}), (1, {"points": 99}),
                          (0, {"font_size": 8}), (0, {"font_size": 17}), (0, {"figure_size": 4})]:
        invalid = deepcopy(old_layout)
        invalid["items"][index].update(change)
        assert client.post(sheet + "/preview", json={"layout": invalid}).status_code == 422

    old_edit = {"expected_version": initial["version"], "layout": old_layout}
    first = ok(client.put(sheet, json=old_edit))
    assert first["layout"] == old_layout and first["regions"] == preview["regions"]
    assert first["version"] == preview["version"]
    assert ok(client.put(sheet, json=old_edit)) == first
    download = client.get(sheet + ".pdf")
    assert download.status_code == 200 and download.content.startswith(b"%PDF-")
    stored = main.STORE.paper_sheet(SCHOOL, TEACHER, paper_id=pid, version=first["version"])
    new_layout = deepcopy(old_layout)
    new_layout.update(title="第二次印刷", columns=1)
    new_layout["items"][1].update(rows=8)
    revised = ok(client.put(sheet, json={"expected_version": first["version"], "layout": new_layout}))
    assert revised["version"] != first["version"]
    assert client.put(sheet, json=old_edit).status_code == 409
    main.STORE = P2SQLiteStore(db_path)
    assert ok(client.get(sheet)) == revised
    old_again = client.get(sheet + ".pdf", params={"version": first["version"]})
    assert old_again.status_code == 200
    assert layout.identify(next(scans._pages(old_again.content, 5)))[:2] == (first["version"], 0)
    current = list(scans._pages(client.get(sheet + ".pdf").content, 5))
    assert layout.identify(current[1])[:2] == (revised["version"], 1)
    with ZipFile(BytesIO(client.get(path + "/package.zip").content)) as bundle:
        student, answers, card = bundle.namelist()
        student_copy = Document(BytesIO(bundle.read(student)))
        assert not student_copy.tables and chosen[0]["stem"] in "\n".join(p.text for p in student_copy.paragraphs)
        assert Document(BytesIO(bundle.read(answers))).tables
        assert layout.identify(next(scans._pages(bundle.read(card), 5)))[:2] == (revised["version"], 0)
    for actor in strangers:
        assert client.get(path + "/package.zip").status_code == 404
    actor = owner

    answers = {1: keys[0], 3: keys[2]}
    student_a = photos_of_printed_copy(download.content, stored, answers)
    wrong = "B" if keys[0] == "A" else "A"
    student_b = photos_of_printed_copy(download.content, stored, {1: wrong, 3: keys[2]})

    def jpg(img):
        return ("files", ("photo.jpg", image_bytes(img.rotate(90, expand=True), quality=87), "image/jpeg"))

    front, back = map(jpg, student_a)
    pdf_b = image_bytes(student_b[0], "PDF", save_all=True, append_images=student_b[1:], quality=94, resolution=200)
    multi = ("files", ("scans.pdf", pdf_b, "application/pdf"))

    def upload(files, **extra):
        return client.post(scans_url, data={"mode": "sheet", "class_id": CLASS, **extra}, files=files)

    for actor in strangers:
        for suffix in ("/sheet", "/answers.docx", "/sheet.pdf?version=" + first["version"]):
            assert client.get(path + suffix).status_code == 404
        assert client.put(sheet, json=old_edit).status_code == 404
        assert upload([front, back]).status_code == 422
    actor = owner
    for files in ([front], [back, front], [front, front], [front, jpg(current[1])], [front, back, front]):
        assert upload(files).status_code == 422
    assert upload([front, back], paper_id="another_paper").status_code == 422
    assert upload([front, back], paper_id=pid, key=json.dumps([{"answer": wrong, "points": 99}])).status_code == 422
    assert ok(client.get(scans_url))["items"] == []

    # No paper_id or key is supplied: identify the older edition from the QR.
    batch = ok(upload([front, back, multi]))
    assert batch["paper_id"] == pid and batch["sheet_version"] == first["version"]
    assert batch["page_count"] == 2 and batch["leaf_questions"] == [[1], [2, 3]]
    assert [k["answer"] for k in batch["key"]] == keys
    assert [k["points"] for k in batch["key"]] == points and batch["total"] == sum(points)
    assert batch["key"][1]["criteria"] and batch["key"][1]["reference"] == chosen[1]["answer"]
    student_a, student_b = batch["pages"]
    assert [r["answer"] for r in student_a["answers"]] == keys
    assert [r["answer"] for r in student_b["answers"]] == [wrong, "", keys[2]]
    assert student_a["score"] == 6.5 and student_b["score"] == 4
    assert student_a["answers"][1]["score"] is None
    batch_url = scans_url + "/" + batch["id"]
    leaf_url = batch_url + "/pages/" + student_a["id"]
    for index in (0, 1):
        saved_image = client.get(leaf_url, params={"leaf": index})
        assert saved_image.status_code == 200
        assert layout.identify(Image.open(BytesIO(saved_image.content)))[:2] == (first["version"], index)
    assert client.get(leaf_url, params={"leaf": 2}).status_code == 404
    for actor in strangers:
        assert client.get(batch_url).status_code == client.get(leaf_url + "?leaf=1").status_code == 404
    actor = owner
    payload = {"version": batch["version"], "publish": True, "pages": deepcopy(batch["pages"])}
    for row, student_id in zip(payload["pages"], STUDENTS):
        row.update(student_id=student_id, reviewed=True)
    assert client.put(batch_url, json=payload).status_code == 422
    for row, grade in zip(payload["pages"], [5.25, 0]):
        row["answers"][1]["score"] = grade
    bad = deepcopy(payload)
    bad["pages"][1]["answers"][1]["score"] = 7.01
    assert client.put(batch_url, json=bad).status_code == 422
    assert ok(client.get(batch_url)) == batch
    # Deliberately supplied objective totals must never affect effective scores.
    payload["pages"][1]["answers"][0]["score"] = 99
    payload["publish"] = False
    saved = ok(client.put(batch_url, json=payload))
    assert [r["score"] for r in saved["pages"]] == [11.75, 4]
    assert not scans.published_scores(db_path, SCHOOL, STUDENTS)
    payload.update(version=saved["version"], publish=True)
    published = ok(client.put(batch_url, json=payload))
    assert published["published_at"] and client.put(batch_url, json=payload).status_code == 409
    result = scans.published_scores(db_path, SCHOOL, STUDENTS, breakdown_for="s1")
    scores = {row["student_id"]: row for row in result}
    assert set(scores) == set(STUDENTS)
    assert scores["s1"]["score"] == 11.75 and scores["s2"]["score"] == 4
    assert [r["score"] for r in scores["s1"]["items"]] == [2.5, 5.25, 4]
    assert "items" not in scores["s2"] and not scans.published_scores(db_path, "other_school", STUDENTS)
    summary = ok(client.get("/teacher/classes"))["classes"][0]
    assert summary["published"] == 2
    assert sorted(s["scores"][0]["score"] for s in summary["students"]) == [4, 11.75]

    # Writing areas are independent layout children, never independent marks.
    chem = ok(client.post(papers, json={
        "course_id": "senior-chemistry", "title": "化学分问",
        "items": [{"question_id": "senior-chemistry-stem-02", "points": 6}]
    }))
    chem_path = f"{papers}/{chem['id']}/sheet"
    auto = ok(client.get(chem_path))
    configuration = deepcopy(auto["layout"])
    first_question = configuration["items"][0]
    assert first_question["kind"] == "parts"
    parts = first_question["parts"]
    assert [p["kind"] for p in parts] == ["fill", "fill", "lines"]
    regions = [r for r in auto["regions"][0] if r.get("part")]
    assert [r["part"] for r in regions] == [1, 2, 3]
    assert regions[0]["y"] == regions[1]["y"] and regions[0]["x"] < regions[1]["x"]
    for invalid_parts in ([], parts*5, [{**parts[0], "rows": 21}], [{**parts[0], "points": 6}],
                          [{**parts[0], "kind": "choice"}], [{**parts[0], "label": "字"*33}]):
        bad_layout = {**configuration, "items": [{**first_question, "parts": invalid_parts}]}
        assert client.post(chem_path + "/preview", json={"layout": bad_layout}).status_code == 422
    configuration.update(spacing=11)
    parts[0].update(label="分子一", suffix="（填写）")
    parts[2].update(kind="blank", rows=20)
    new = ok(client.put(chem_path, json={"layout": configuration, "expected_version": auto["version"]}))
    assert new == ok(client.get(chem_path)) and new["version"] != auto["version"]
    assert new["layout"] == configuration and new["pages"] == [{"numbers": [1]}, {"numbers": [1]}]
    assert [r["part"] for r in new["regions"][1] if r.get("part")] == [3]
    printed = client.get(chem_path + ".pdf").content
    record = ok(upload([("files", ("chem.pdf", printed, "application/pdf"))], paper_id=chem["id"]))
    assert record["leaf_questions"] == [[1], [1]] and len(record["key"]) == 1
    assert record["total"] == 6 and record["pages"][0]["answers"][0]["score"] is None
    assert record["key"][0]["reference"] == chem["items"][0]["marking"]["answer"]


def check(db_path):
    with patch.dict(os.environ, {"CAMPUS_P2_SQLITE_PATH": str(db_path)}):
        from app import main
    with patch.object(main, "P2_DB_PATH", db_path), patch.object(main, "STORE", P2SQLiteStore(db_path)), \
         patch.object(main, "_load_identity_directory", side_effect=directory), \
         patch.dict(main.app.dependency_overrides), TestClient(main.app) as client:
        workflow(main, client, db_path)


if __name__ == "__main__":
    with TemporaryDirectory() as folder:
        check(Path(folder) / "workflow.sqlite")
    print("Paper, layout edits, printed editions, QR matching, multi-page scans, review and publication verified.")
