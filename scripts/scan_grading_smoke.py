"""Exercise real image/PDF scoring, review and role isolation using a temporary SQLite DB.

Add --ocr on a Windows host with Chinese OCR and Microsoft YaHei installed to
also exercise the OS recognizer end to end, rather than just its transcript.
"""
from copy import deepcopy
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch
import json
import sys

import cv2
import numpy as np
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT)]
from app import scan_grading as scans  # noqa: E402


def image_bytes(image, fmt="JPEG", **options):
    output = BytesIO()
    image.save(output, format=fmt, **options)
    return output.getvalue()


def fill(page, number, answer, color=10):
    pen = ImageDraw.Draw(page)
    for letter in answer:
        x, y = scans._bubble(number - 1, scans.CHOICES.index(letter))
        pen.ellipse((x-20, y-21, x+21, y+20), fill=(color,)*3)


def phone_photo(page):
    """Simulate perspective, background, lens blur, side lighting and rotation."""
    w, h = page.size
    target = np.float32([[210, 54], [1360, 190], [1520, 2050], [57, 1938]])
    transform = cv2.getPerspectiveTransform(np.float32([[0, 0], [w, 0], [w, h], [0, h]]), target)
    warped = cv2.warpPerspective(np.asarray(page), transform, (1600, 2100), borderValue=(164, 145, 119))
    warped = cv2.GaussianBlur(warped, (5, 5), 1.3)
    shadow = np.linspace(.42, 1, 1600)[None, :, None]
    photo = Image.fromarray((warped * shadow).astype("uint8")).rotate(90, expand=True)
    photo.thumbnail((1250, 1250))
    return image_bytes(photo, quality=72)


def check_images():
    page = scans._card_image().convert("RGB")
    expected = ["AD" if i == 3 else scans.CHOICES[i % 4] for i in range(40)]
    for i, answer in enumerate(expected, 1):
        fill(page, i, answer, color=39)
    photo = Image.open(BytesIO(phone_photo(page)))
    aligned = scans._rectify(photo)
    assert aligned is not None
    read = scans._read_marks(aligned, 40)
    assert [a for a, _ in read.values()] == expected
    cropped = page.crop((200, 200, 1500, 2050))
    assert scans._rectify(cropped) is None
    assert scans._paper_answers("1. A. B. C. D.\n2. B\n3. 答：C\n参考答案\n4. 答：D", 4) == {
        2: ("C", "请核对文字识别")}
    assert scans._paper_answers("1. 答：A\n1. 答：A", 1)[0][0] == ""
    assert scans._paper_answers("第100题 答：CD\n101(B)", 100)[99][0] == "CD"
    if "--ocr" in sys.argv:
        page = Image.new("RGB", (1000, 1100), "white")
        draw = ImageDraw.Draw(page)
        font = ImageFont.truetype("C:/Windows/Fonts/msyh.ttc", 50)
        for i, line in enumerate(["1. 答：A", "2. 作答：AC", "3. ABCD", "4. 答：B"]):
            draw.text((90, 150*i+50), line, font=font, fill="black")
        rows, _, _ = scans._recognize(page, "paper", [scans._Question(answer="A", points=2)] * 4)
        assert [r["answer"] for r in rows] == ["A", "AC", "", "B"], rows
        print("Local photo OCR verified.")


def check_service(path):
    app = FastAPI()
    actor = SimpleNamespace(tenant_id="school_1", role="teacher", actor_id="teacher_1")
    groups = [{"id": "c1", "name": "一班", "students": [
        {"id": f"s{i}", "name": str(i)} for i in range(1, 4)]}]
    app.include_router(scans.create_router(lambda: actor, lambda: path, lambda actor: groups))
    client = TestClient(app)
    base = "/teacher/scans"
    blank = client.get(base + "/template.pdf")
    assert blank.content.startswith(b"%PDF-") and blank.headers["content-type"] == "application/pdf"
    template = next(scans._pages(blank.content, 1))
    assert all(not a[0] for a in scans._read_marks(scans._rectify(template), 40).values())
    first = scans._card_image().convert("RGB")
    fill(first, 1, "A")
    fill(first, 2, "CD")
    fill(first, 3, "AB")
    fill(first, 4, "C", 186)
    second = scans._card_image().convert("RGB")
    fill(second, 1, "B")
    fill(second, 2, "D")
    pdf = image_bytes(first, "PDF", resolution=200, save_all=True, append_images=[second], quality=95)
    key = [{"answer": choice, "points": 1.5} for choice in ["A", "DC", "A", "C", ""]]
    params = {"title": "周练", "class_id": "c1", "mode": "card", "key": json.dumps(key)}
    files = [("files", ("answer.jpg", phone_photo(second), "image/jpeg")),
             ("files", ("batch.pdf", pdf, "application/pdf"))]

    def upload(**extra):
        return client.post(base, data={**params, **extra}, files=files)

    assert upload(class_id="forbidden").status_code == 403
    for invalid in ([], [{"answer": "AA", "points": 1}], [{"answer": "E", "points": 1}],
                    [{"answer": "C", "points": 0}], key * 9):
        assert upload(key=json.dumps(invalid)).status_code == 422
    for malformed in (b"corrupt", b"%PDF-not-a-document"):
        bad = client.post(base, data=params, files={"files": ("bad.pdf", malformed, "application/pdf")})
        assert bad.status_code == 422
    assert client.get(base).json()["data"]["items"] == []

    response = upload()
    assert response.status_code == 200, response.text
    batch = response.json()["data"]
    assert batch["total"] == 7.5 and batch["page_count"] == 3
    assert batch["key"][1]["answer"] == "CD"
    assert batch["version"] == 1 and not batch["published_at"]
    url = base + "/" + batch["id"]
    assert client.get(url).json()["data"] == batch
    phone, one, two = batch["pages"]
    assert phone["answers"] == two["answers"] and not phone["warning"]
    assert one["score"] == 3 and [q["answer"] for q in one["answers"]] == ["A", "CD", "AB", "", ""]
    assert "多个" in one["answers"][2]["issue"] and "不清" in one["answers"][3]["issue"]
    assert two["score"] == 0 and "未填涂" in two["answers"][2]["issue"]
    picture = url + "/pages/" + phone["id"]
    assert Image.open(BytesIO(client.get(picture).content)).format == "JPEG"
    assert client.get(url + "/pages/missing").status_code == 404

    payload = {"version": 1, "publish": False, "pages": deepcopy(batch["pages"])}
    for i, page in enumerate(payload["pages"], 1):
        page.update(student_id=f"s{i}", reviewed=True)
        page["answers"][0]["score"] = 90  # Must never override the server's objective score.
        page["answers"][-1]["score"] = 1.25
    payload["pages"][0]["answers"][0]["answer"] = "A"
    for key_name, value in (("student_id", "s1"), ("student_id", "outsider"), ("student_id", ""),
                            ("reviewed", False), ("id", "wrong-page"), ("answers", [])):
        bad = deepcopy(payload)
        bad["publish"] = True
        bad["pages"][1][key_name] = value
        assert client.put(url, json=bad).status_code == 422
    bad = deepcopy(payload)
    bad["pages"][-1]["answers"][-1]["score"] = 1.51
    assert client.put(url, json=bad).status_code == 422
    assert client.get(url).json()["data"] == batch

    saved = client.put(url, json=payload).json()["data"]
    assert saved["version"] == 2 and saved["pages"][0]["reviewed"]
    assert saved["pages"][0]["score"] == 2.75
    assert client.put(url, json=payload).status_code == 409
    assert not scans.published_scores(path, "school_1", ["s1", "s2"])
    payload.update(publish=True, version=2)
    for field, other in (("tenant_id", "school_2"), ("actor_id", "teacher_2")):
        original = getattr(actor, field)
        setattr(actor, field, other)
        assert client.get(base).json()["data"]["items"] == []
        assert client.get(url).status_code == client.get(picture).status_code == 404
        assert client.put(url, json=payload).status_code == 404
        setattr(actor, field, original)
    for role in ("parent", "student", "school", "service"):
        actor.role = role
        assert client.get(base).status_code == client.get(picture).status_code == 403
        assert client.put(url, json=payload).status_code == 403
    actor.role = "teacher"
    cls = groups.pop()
    assert client.get(url).status_code == 404 and client.put(url, json=payload).status_code == 404
    groups.append(cls)
    published = client.put(url, json=payload).json()["data"]
    assert published["published_at"] and client.put(url, json=payload).status_code == 409
    scores = scans.published_scores(path, "school_1", ["s2"])
    assert len(scores) == 1 and scores[0]["score"] == 4.25 and scores[0]["student_id"] == "s2"
    scores = scans.published_scores(path, "school_1", ["s1", "s2"], breakdown_for="s1")
    assert all(("items" in score) == (score["student_id"] == "s1") for score in scores)
    own = next(score for score in scores if score["student_id"] == "s1")
    assert own["items"][0] == {"response": "A", "score": 1.5, "total": 1.5}
    assert not scans.published_scores(path, "school_2", ["s2"])
    assert not scans.published_scores(path, "school_1", [])
    with patch.object(scans, "read_photo_text", return_value="1. 答：B\n2. 作答：DC\n3. A. 雨 B. 雪"):
        paper = upload(mode="paper").json()["data"]["pages"][0]
        assert [r["answer"] for r in paper["answers"]] == ["B", "CD", "", "", ""]
        assert paper["score"] == 1.5


if __name__ == "__main__":
    check_images()
    with TemporaryDirectory() as directory:
        check_service(Path(directory) / "scans.sqlite3")
    print("Scan template, skewed OMR, PDF, paper answers, review, publication, persistence and identity verified.")
