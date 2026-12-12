"""Synthetic third-party cards for calibration and reviewed scoring, using temporary storage."""
# ruff: noqa: E402
from io import BytesIO
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

import cv2
from fastapi import FastAPI
from fastapi.testclient import TestClient
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT), str(ROOT / "scripts")]
from app import original_omr, paper_imports, paper_layout, scan_grading as scans
from app.persistence import P2SQLiteStore
from original_card_smoke import _encode

ZONE = dict(page=1, first=1, last=3, ax=.30, ay=.30, dx=.75, dy=.50)


def card(answers=("", "", ""), *, shade=28):
    page = Image.new("RGB", (1000, 1400), "white")
    pen = ImageDraw.Draw(page)

    def text(x, y, value, size, bold=False):
        pen.text((x, y), value, fill="#1b2b3b", font=paper_layout._font(size, bold), anchor="mm")

    text(500, 100, "初中数学单元练习答题卡", 45, True)
    text(500, 194, "姓名 ____________　 班级 ____________　 学号 ____________", 26)
    pen.line((80, 243, 920, 243), fill="#1b2b3b", width=3)
    text(213, 312, "一、选择题", 30, True)
    for i, answer in enumerate(answers):
        y = 420+140*i
        text(150, y, f"{i+1}.", 30)
        for j, letter in enumerate("ABCD"):
            x = 300+150*j
            pen.ellipse((x-21, y-21, x+21, y+21), outline="#1b2b3b", width=3)
            text(x, y, letter, 22)
            if letter in answer:
                pen.ellipse((x-17, y-17, x+17, y+17), fill=(shade,)*3)
    pen.line((80, 792, 920, 792), fill="#1b2b3b", width=3)
    text(213, 862, "二、解答题", 30, True)
    text(150, 930, "4.", 30)
    pen.rectangle((95, 971, 905, 1229), outline="#738597", width=2)
    text(500, 1310, "请在指定区域内作答　　共 1 页", 24)
    return page


def _photo(marked):
    corners = np.float32([[0, 0], [1000, 0], [1000, 1400], [0, 1400]])
    tilted = np.float32([[45, 12], [981, 52], [999, 1360], [17, 1389]])
    matrix = cv2.getPerspectiveTransform(corners, tilted)
    gray = cv2.warpPerspective(np.asarray(marked.convert("L")), matrix, (1000, 1400), borderValue=190)
    gray = cv2.GaussianBlur(gray, (3, 3), .6)
    shade = np.linspace(.66, 1., 1000)
    return Image.fromarray((gray*shade).astype("uint8")).convert("RGB")


def _check_images(blank, marked):
    for fmt in ("PNG", "JPEG", "WEBP", "PDF"):
        data = _encode(blank, fmt)
        first = original_omr.preview(data, 1)
        assert first.startswith(b"\x89PNG")
        assert Image.open(BytesIO(first)).width >= 1000
        reader = original_omr.Reader(data, [ZONE], 1)
        assert [x[0] for x in reader.read(marked, 1).values()] == ["A", "C", "B"], fmt
    for data, page in ((_encode(blank), 2), (_encode(blank), 0), (b"invalid", 1)):
        try:
            original_omr.preview(data, page)
        except ValueError:
            pass
        else:
            raise AssertionError("Invalid preview request succeeded")
    reader = original_omr.Reader(_encode(blank), [ZONE], 1)
    actual = reader.read(_photo(marked), 1)
    assert [x[0] for x in actual.values()] == ["A", "C", "B"], actual
    for page in (blank, card(["A", "B", "D"], shade=160), marked.rotate(18, fillcolor="white"),
                 Image.new("RGB", blank.size, "black"), marked.crop((50, 200, 980, 900))):
        assert all(not value and issue for value, issue in reader.read(page, 1).values())
    single = {**ZONE, "page": 2, "first": 3, "ay": .50}
    pdf = _encode(blank, "PDF", save_all=True, append_images=[blank])
    assert Image.open(BytesIO(original_omr.preview(pdf, 2))).height == 2400
    reader = original_omr.Reader(pdf, [single], 2)
    assert reader.read(marked, 1) == {} and reader.read(marked, 2)[3][0] == "B"
    duplicate = original_omr.Reader(_encode(blank), [ZONE, ZONE], 1)
    assert all(not x[0] for x in duplicate.read(marked, 1).values())


def _check_api(path, blank, marked):
    store = P2SQLiteStore(path)
    actor = SimpleNamespace(tenant_id="school", actor_id="teacher", role="teacher")
    app = FastAPI()
    classes = [{"id": "one", "students": [{"id": str(i)} for i in range(8)]}]
    app.include_router(scans.create_router(lambda: actor, lambda: path, lambda a: classes, lambda: store))
    client = TestClient(app)
    endpoint = "/teacher/scans"
    content = _encode(blank)

    def archive(keys):
        items = [{"number": i, "points": 2, "answer": key, "question_type": "选择题",
                  "kind": "choice", "rows": 1} for i, key in enumerate(keys, 1)]
        draft = paper_imports.ReviewedPaper(title="原卡填涂测试", course_id="junior-math", request_id=uuid4(),
                                           items=items, card_pages=1, original_zones=[ZONE])
        files = {"paper": ("paper.png", content), "card": ("card.png", content)}
        return paper_imports._archive(store, actor, files, draft)

    def upload(paper, images, pages=1):
        payload = {"mode": "original", "class_id": "one", "paper_id": paper["id"], "original_pages": pages}
        photos = [("files", ("scan.png", _encode(image), "image/png")) for image in images]
        return client.post(endpoint, data=payload, files=photos)

    paper = archive(["A", "C", "B"])
    assert upload(paper, [marked, marked], pages=2).status_code == 422
    with patch.object(scans, "read_photo_text", side_effect=AssertionError("Calibrated rows must not use OCR")):
        response = upload(paper, [marked, _photo(marked), card(["AB", "A", ""]), blank, marked.rotate(18)])
    assert response.status_code == 200, response.text
    batch = response.json()["data"]
    assert [p["score"] for p in batch["pages"]] == [6, 6, 0, 0, 0]
    assert [a["score"] for a in batch["pages"][2]["answers"]] == [None, 0, None]
    assert all(a["score"] is None for p in batch["pages"][3:] for a in p["answers"])
    assert all(not p["reviewed"] for p in batch["pages"])
    mixed = archive(["A", "C", "", "B"])
    with patch.object(scans, "read_photo_text", return_value="1. 答：A\n2. 答：B\n4. 答：B"):
        batch = upload(mixed, [card(["", "C", "A"])]).json()["data"]
        # OCR cannot fill an uncertain calibrated row. An unkeyed choice is manual.
        assert [a["score"] for a in batch["pages"][0]["answers"]] == [None, 2, None, 2]
    with patch.object(store, "paper_file", return_value=None):
        assert upload(paper, [marked]).status_code == 422


if __name__ == "__main__":
    blank = card()
    marked = card(["A", "C", "B"])
    if "--samples" in sys.argv:
        folder = ROOT / "data" / "ui-check"
        folder.mkdir(parents=True, exist_ok=True)
        blank.save(folder / "omr-blank.png")
        marked.save(folder / "omr-marked.png")
    _check_images(blank, marked)
    with TemporaryDirectory() as directory:
        _check_api(Path(directory) / "omr.sqlite3", blank, marked)
    print("Original-card previews, alignment, mark detection, rejection and OCR fallback verified.")
