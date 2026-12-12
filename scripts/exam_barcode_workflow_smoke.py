"""Exercise printed labels, scan ownership, corrections and publication in an isolated school."""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from io import BytesIO
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT), str(ROOT / "scripts")]
from app import exam_labels, paper_layout, scan_grading as scans  # noqa: E402
from app.persistence import P2SQLiteStore  # noqa: E402
from paper_sheet_workflow_smoke import CLASS, SCHOOL, TEACHER, directory, ok, photos_of_printed_copy  # noqa: E402
from scan_grading_smoke import image_bytes, phone_photo  # noqa: E402
from original_card_smoke import _archive  # noqa: E402


def jpg(data):
    return "files", ("scan.jpg", data if isinstance(data, bytes) else image_bytes(data, quality=91), "image/jpeg")


def pdf(images):
    data = image_bytes(images[0], "PDF", save_all=True, append_images=images[1:], quality=95, resolution=200)
    return "files", ("scans.pdf", data, "application/pdf")


def sticker(content, index=0):
    page = next(scans._pages(content, 1))
    return page.crop(exam_labels.label_box(page.size, index)).resize((512, 197), Image.Resampling.LANCZOS)


def labeled(sheet, label, area):
    result = sheet.copy()
    x, y, right, bottom = area
    result.paste(label, ((right+x-label.width)//2, (bottom+y-label.height)//2))
    return result


def check(main, client, db_path):
    owner = main.ActorContext(TEACHER, "teacher", SCHOOL, True)
    rooms = [
        {"id": CLASS, "name": "初三（1）班", "students": [{"id": sid, "name": "同名学生"} for sid in ("s1", "s2")]},
        {"id": "other", "name": "二班", "students": [{"id": "s3", "name": "乙"}]},
        {"id": "empty", "name": "新班", "students": []},
    ]
    # Use the same roster throughout, including when class membership changes.
    with patch.object(main, "_campus_roster", side_effect=lambda a: a), \
         patch.object(main.campus_accounts, "classrooms", side_effect=lambda a, teacher_id: rooms):
        workflow(main, client, db_path, rooms, owner)


def workflow(main, client, db_path, rooms, owner):
    actor = owner
    main.app.dependency_overrides[main.actor_context] = lambda: actor
    papers, scans_url = "/teacher/papers", "/teacher/scans"
    new_paper = {"title": "条形码期末考试", "course_id": "junior-math",
                 "items": [{"question_id": "junior-math-01", "points": 3},
                           {"question_id": "junior-math-demo-20", "points": 4}]}
    paper = ok(client.post(papers, json=new_paper))
    other = ok(client.post(papers, json=new_paper))
    path = papers+"/"+paper["id"]
    sheet_path = path+"/sheet"
    default = ok(client.get(sheet_path))
    assert default["layout"]["barcode"] is False
    config = deepcopy(default["layout"])
    config["barcode"] = True
    config["items"][1]["break_before"] = True
    assert client.post(sheet_path+"/preview", json={"layout": {**config, "barcode": 1}}).status_code == 422
    saved = ok(client.put(sheet_path, json={"layout": config, "expected_version": default["version"]}))
    assert len(saved["pages"]) == 2
    edition = main.STORE.paper_sheet(SCHOOL, TEACHER, paper_id=paper["id"])
    box = paper_layout.barcode_box(edition["pages"][0])
    assert box and not paper_layout.barcode_box(edition["pages"][1])

    def labels(room=CLASS, student=None, pid=paper["id"]):
        params = {"class_id": room}
        if student is not None:
            params["student_id"] = student
        return client.get(f"{papers}/{pid}/barcodes.pdf", params=params)

    for role in ("student", "parent", "school", "service"):
        actor = main.ActorContext(TEACHER, role, SCHOOL, True)
        assert labels().status_code == 403
    for actor in (main.ActorContext("another", "teacher", SCHOOL, True),
                  main.ActorContext(TEACHER, "teacher", "other_school", True)):
        assert labels().status_code == 404
    actor = owner
    assert labels("private").status_code == 403
    assert labels("empty").status_code == labels(student="s3").status_code == 422
    assert not main.STORE.paper_barcodes(SCHOOL, TEACHER, paper["id"], CLASS)

    def issue(_):
        return main.STORE.paper_barcodes(SCHOOL, TEACHER, paper["id"], CLASS, issue_for=("s1", "s2"))

    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(issue, range(5)))
    codes = results[0]
    assert all(row == codes for row in results) and len(set(codes.values())) == 2
    assert not main.STORE.paper_barcodes("another", TEACHER, paper["id"], CLASS, issue_for=("s1",))
    response = labels()
    assert response.status_code == 200 and "no-store" in response.headers["cache-control"]
    assert response.headers["content-type"] == "application/pdf"
    first, second = sticker(response.content), sticker(response.content, 1)
    assert exam_labels.read(first) == {codes["s1"]}
    assert exam_labels.read(second) == {codes["s2"]}
    main.STORE = P2SQLiteStore(db_path)
    assert exam_labels.read(sticker(labels(student="s2").content)) == {codes["s2"]}
    unrelated = sticker(labels(pid=other["id"]).content)
    assert exam_labels.read(unrelated).isdisjoint(codes.values())
    front, back = photos_of_printed_copy(client.get(sheet_path+".pdf").content, edition, {1: "C", 2: "D"})
    a, b = labeled(front, first, box), labeled(front, second, box)
    # A reprint and an old layout can coexist. The scan identifies its printed version.
    saved_again = ok(client.put(sheet_path, json={"layout": {**config, "title": "下一版"}, "expected_version": saved["version"]}))
    assert saved_again["version"] != saved["version"]
    assert exam_labels.read(sticker(labels(student="s1").content)) == {codes["s1"]}

    def upload(*files, mode="sheet", class_id=CLASS, **kwargs):
        return ok(client.post(scans_url, files=list(files), data={"class_id": class_id, "mode": mode, **kwargs}))

    def verify(stage, expected):
        records = stage["pages"]
        assert [p["barcode_status"] for p in records] == expected, [(p["barcode_status"], p["warning"]) for p in records]
        assert all(not p["reviewed"] for p in records)
        for p in records:
            if p["barcode_status"] != "matched":
                assert p["student_id"] == p["barcode_student_id"] == "" and p["warning"]
        return records

    batch = upload(jpg(phone_photo(a)), jpg(back), pdf([b, back]))
    assert batch["sheet_version"] == saved["version"]
    rows = verify(batch, ["matched", "matched"])
    assert [p["student_id"] for p in rows] == ["s1", "s2"] and all(p["score"] == 7 for p in rows)
    assert not scans.published_scores(db_path, SCHOOL, list(codes))
    assert ok(client.get(scans_url+"/"+batch["id"])) == batch
    unassigned = upload(jpg(front), jpg(back))
    verify(unassigned, ["missing"])
    verify(upload(jpg(labeled(front, unrelated, box)), jpg(back)), ["unknown"])
    verify(upload(jpg(b), jpg(back), class_id="other"), ["unknown"])
    verify(upload(pdf([a, back, a, back])), ["duplicate", "duplicate"])
    verify(upload(jpg(a), jpg(labeled(back, second, (245, 1100, 805, 1336)))), ["conflict"])
    verify(upload(jpg(labeled(a, second, (245, 1100, 805, 1336))), jpg(back)), ["conflict"])
    dropped = rooms[0]["students"].pop()
    verify(upload(jpg(b), jpg(back)), ["unknown"])
    rooms[0]["students"].append(dropped)

    def submit(data, publish=False):
        return client.put(scans_url+"/"+data["id"], json={
            "version": data["version"], "pages": data["pages"], "publish": publish,
        })

    notice = unassigned["pages"][0]["warning"]
    unassigned = ok(submit(unassigned))
    assert unassigned["pages"][0]["warning"] == notice
    unassigned["pages"][0].update(student_id="s1")
    assert ok(submit(unassigned))["pages"][0]["barcode_status"] == "manual"
    corrected = upload(jpg(a), jpg(back))
    row = corrected["pages"][0]
    row.update(student_id="s2")
    assert submit(corrected).status_code == 422
    row["barcode_override"] = True
    changed = ok(submit(corrected))["pages"][0]
    assert changed["barcode_status"] == "manual" and changed["barcode_student_id"] == "s1"
    assert changed["student_id"] == "s2" and not changed["reviewed"]
    assert submit(batch, True).status_code == 422
    for page in rows:
        page["reviewed"] = True
    published = ok(submit(batch, True))
    assert published["published_at"]
    again = upload(jpg(a), jpg(back))
    again["pages"][0]["reviewed"] = True
    assert submit(again, True).status_code == 409
    assert len(scans.published_scores(db_path, SCHOOL, list(codes))) == 2

    # An imported booklet without the system QR can use a sticker in free space on page 1.
    imported = _archive(main.STORE, owner, manual=True)
    label = sticker(labels(student="s1", pid=imported["id"]).content)
    blank = Image.new("RGB", (1200, 1600), "white")
    marked = labeled(blank, label, (550, 180, 1110, 416))
    original = upload(pdf([marked, blank]), mode="original", paper_id=imported["id"], original_pages=2)
    assert verify(original, ["matched"])[0]["student_id"] == "s1"


if __name__ == "__main__":
    with TemporaryDirectory() as folder:
        db_path = Path(folder) / "barcodes.sqlite"
        with patch.dict(os.environ, {"CAMPUS_P2_SQLITE_PATH": str(db_path)}):
            from app import main
        with patch.object(main, "P2_DB_PATH", db_path), patch.object(main, "STORE", P2SQLiteStore(db_path)), \
             patch.object(main, "_load_identity_directory", side_effect=directory), \
             patch.dict(main.app.dependency_overrides), TestClient(main.app) as client:
            check(main, client, db_path)
    print("Exam barcode printing, reissue, ownership, recognition, conflict handling and publication passed.")
