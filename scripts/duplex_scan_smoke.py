"""A3 PDF, phone camera, duplex ordering and partial/mismatched scan rejection."""
from copy import deepcopy
from io import BytesIO
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT), str(ROOT / "scripts")]
from app import duplex_scan, exam_labels, paper_layout, scan_grading as scans  # noqa: E402
from app.persistence import P2SQLiteStore  # noqa: E402
from paper_sheet_workflow_smoke import CLASS, SCHOOL, TEACHER, directory, ok  # noqa: E402
from scan_grading_smoke import image_bytes, phone_photo  # noqa: E402

W, H = scans.WIDTH, scans.HEIGHT


def jpg(image):
    return "files", ("photo.jpg", image_bytes(image, quality=91), "image/jpeg")


def bundle(*images):
    data = image_bytes(images[0], "PDF", save_all=True, append_images=list(images[1:]), quality=96, resolution=200)
    return "files", ("scans.pdf", data, "application/pdf")


def fill(image, page, answers):
    draw = ImageDraw.Draw(image)
    for number, bubbles in page["bubbles"].items():
        for letter in answers[int(number)-1]:
            x, y = bubbles["ABCD".index(letter)]
            draw.ellipse((x-16, y-16, x+16, y+16), fill=(15, 17, 21))


def sticker(image, label, box):
    copy = image.copy()
    x, y, right, bottom = box
    copy.paste(label, ((right+x-label.width)//2, (bottom+y-label.height)//2))
    return copy


def dense_matrix():
    # Four panels of 25 answers exercise both sides of the fold, including
    # the last row and the compact cells adjacent to a multi-select answer.
    question = {"question_type": "多项选择", "answer": "BD", "options": list("ABCD"), "points": 2}
    paper = {"title": "双面填涂", "items": [question]*100}
    config = paper_layout.defaults(paper)
    config.update(paper_size="A3", barcode=True)
    for split in (25, 50, 75):
        config["items"][split]["break_before"] = True
    pages = json.loads(json.dumps(paper_layout.plan(paper, config)))
    # This QR pattern exercises the low-contrast phone decoder after PDF rasterization.
    version = "579b4b243fb90366"
    answers = ["A", "C", "BD", "ABCD", "D"]*20
    decoded = {}
    pdf = paper_layout.pdf(paper, config, version, pages)
    for i, raster in enumerate(scans._pages(pdf, 2)):
        face = raster.resize((2*W, H), Image.Resampling.LANCZOS)
        fill(face, pages[i], answers)
        phone = phone_photo(face.rotate(270 if i else 90, expand=True))
        index, _, marks = paper_layout.read(Image.open(BytesIO(phone)), version, pages)
        assert index == i and len(marks) == 50
        decoded.update(marks)
    assert decoded == {i: (answer, "") for i, answer in enumerate(answers, 1)}


def workflow(main, client):
    owner = main.ActorContext(TEACHER, "teacher", SCHOOL, True)
    main.app.dependency_overrides[main.actor_context] = lambda: owner
    bank = ok(client.get("/teacher/paper-bank", params={"course_id": "senior-math"}))["questions"]
    single = [q for q in bank if len(paper_layout.normalized_choice(q)) == 1]
    multi = next(q for q in bank if len(paper_layout.normalized_choice(q)) > 1)
    selected = [single[0], multi, single[1]]
    answers = [paper_layout.normalized_choice(q) for q in selected]
    paper = ok(client.post("/teacher/papers", json={
        "course_id": "senior-math", "title": "双面识别测试",
        "items": [{"question_id": q["id"], "points": i} for i, q in enumerate(selected, 2)],
    }))
    url = "/teacher/papers/" + paper["id"]
    initial = ok(client.get(url+"/sheet"))
    config = deepcopy(initial["layout"])
    config.update(paper_size="A3", barcode=True)
    for item in config["items"][1:]:
        item["break_before"] = True
    saved = ok(client.put(url+"/sheet", json={"layout": config, "expected_version": initial["version"]}))
    version = saved["version"]
    pages = main.STORE.paper_sheet(SCHOOL, TEACHER, paper_id=paper["id"], version=version)["pages"]
    assert [len(p["panels"]) for p in pages] == [2, 1]
    assert [p["numbers"] for p in pages] == [[1, 2], [3]]
    assert pages[0]["bubbles"]["1"][0][0] < W < pages[0]["bubbles"]["2"][0][0]

    # Rasterize the downloaded PDF, including the blank right half on the back.
    data = client.get(url+"/sheet.pdf").content
    front, back = [im.resize((2*W, H), Image.Resampling.LANCZOS) for im in scans._pages(data, 2)]
    for i, face in enumerate((front, back)):
        index, corrected, marks = paper_layout.read(face, version, pages)
        assert index == i and corrected.size == (W*2, H)
        assert marks and all(not answer and warning for answer, warning in marks.values())
        fill(face, pages[i], answers)
    for angle in (90, 180, 270):
        rotated = front.rotate(angle, expand=True)
        index, _, marks = paper_layout.read(rotated, version, pages)
        assert index == 0 and marks == {1: (answers[0], ""), 2: (answers[1], "")}
    # Use the existing portrait phone simulation on a camera turned sideways.
    photo = phone_photo(front.rotate(90, expand=True))
    index, _, marks = paper_layout.read(Image.open(BytesIO(photo)), version, pages)
    assert index == 0 and marks == {1: (answers[0], ""), 2: (answers[1], "")}

    def upload(*files):
        return client.post("/teacher/scans", data={"mode": "sheet", "class_id": CLASS}, files=files)

    # Never allow the ordinary A4 fallback to accept half an A3 submission.
    left = front.crop((0, 0, W, H))
    assert duplex_scan.identify(left) is None
    assert upload(jpg(left), jpg(back)).status_code == 422
    assert upload(jpg(front), jpg(back.crop((0, 0, W, H)))).status_code == 422
    assert upload(jpg(front)).status_code == upload(jpg(back)).status_code == 422
    assert upload(jpg(back), jpg(back)).status_code == 422
    x, y, side = W+paper_layout.QR_X, paper_layout.QR_Y, paper_layout.QR_SIDE
    for replacement in (None, paper_layout._code(version, 1), paper_layout._code("1234567890abcdef", 0)):
        broken = front.copy()
        broken.paste("white", (x, y, x+side, y+side))
        if replacement:
            broken.paste(replacement, (x+(side-replacement.width)//2, y+(side-replacement.height)//2))
        assert upload(jpg(broken), jpg(back)).status_code == 422
    bad_marker = front.copy()
    bad_marker.paste("white", (2*W-200, 60, 2*W-74, 220))
    assert upload(jpg(bad_marker), jpg(back)).status_code == 422
    assert not ok(client.get("/teacher/scans"))["items"]

    # Real labels must bind the front, even when the scanner returns the back first.
    box = paper_layout.barcode_box(pages[0])
    assert box and box[2] < W and paper_layout.barcode_box(pages[1]) is None
    labels = client.get(url+"/barcodes.pdf", params={"class_id": CLASS}).content
    sheet = next(scans._pages(labels, 1))
    tags = [sheet.crop(exam_labels.label_box(sheet.size, i)).resize((512, 197), Image.Resampling.LANCZOS)
            for i in (0, 1)]
    first, second = [sticker(front, tag, box) for tag in tags]
    batch = ok(upload(jpg(back.rotate(180)), jpg(first.rotate(90, expand=True)), bundle(second, back)))
    assert batch["sheet_version"] == version and batch["leaf_questions"] == [[1, 2], [3]]
    assert batch["page_count"] == 2 and batch["total"] == 9
    assert {p["student_id"] for p in batch["pages"]} == {"s1", "s2"}
    for record in batch["pages"]:
        assert record["barcode_status"] == "matched" and record["score"] == 9
        assert [mark["answer"] for mark in record["answers"]] == answers
        path = "/teacher/scans/"+batch["id"]+"/pages/"+record["id"]
        for i in (0, 1):
            original = client.get(path, params={"leaf": i})
            image = Image.open(BytesIO(original.content))
            assert image.size == (2*W, H) and paper_layout.identify(image)[:2] == (version, i)
    conflict = ok(upload(jpg(sticker(back, tags[1], box)), jpg(first)))["pages"][0]
    assert conflict["barcode_status"] == "conflict" and not conflict["student_id"]
    missing = ok(upload(jpg(sticker(back, tags[0], box)), jpg(front)))["pages"][0]
    assert missing["barcode_status"] == "missing" and not missing["student_id"]


def check(db_path):
    with patch.dict(os.environ, {"CAMPUS_P2_SQLITE_PATH": str(db_path)}):
        from app import main
    with patch.object(main, "P2_DB_PATH", db_path), patch.object(main, "STORE", P2SQLiteStore(db_path)), \
         patch.object(main, "_load_identity_directory", side_effect=directory), \
         patch.dict(main.app.dependency_overrides), TestClient(main.app) as client:
        workflow(main, client)


if __name__ == "__main__":
    dense_matrix()
    with TemporaryDirectory() as td:
        check(Path(td)/"duplex.sqlite")
    print("A3 PDF, rotated phone capture, two-panel OMR, partial scans and duplex barcodes verified.")
