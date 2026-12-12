"""Exercise imported-paper scans, uncertain answers and publication in a temporary database."""
# ruff: noqa: E402
from copy import deepcopy
from io import BytesIO
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT)]

from app import paper_imports, scan_grading as scans, teacher_papers
from app.persistence import P2SQLiteStore


def _encode(image, fmt="PNG", **options):
    data = BytesIO()
    image.save(data, format=fmt, **options)
    return data.getvalue()


def _scan(shade):
    return Image.new("RGB", (200, 300), (shade,)*3)


def _file(shade):
    return ("files", (f"{shade}.png", _encode(_scan(shade)), "image/png"))


def _archive(store, actor, *, manual=False):
    content = _encode(_scan(255))
    files = {"paper": ("exam.png", content), "card": ("card.png", content)}
    items = [
        {"number": n, "points": points, "answer": "" if manual else key,
         "question_type": "简答题" if n == 4 else "选择题",
         "kind": "lines" if n == 4 else "choice", "rows": 1}
        for n, (key, points) in enumerate((("A", 2.5), ("DC", 3.5), ("", 4), ("合理即可", 5),
                                           ("B", 1), ("C", 1)), 1)
    ]
    draft = paper_imports.ReviewedPaper(title="导入测验", course_id="junior-math", request_id=uuid4(),
                                       items=items, card_pages=2)
    return paper_imports._archive(store, actor, files, draft)


def check(path):
    store = P2SQLiteStore(path)
    actor = SimpleNamespace(tenant_id="school", actor_id="teacher", role="teacher")
    classes = [{"id": "room", "students": [{"id": f"s{n}"} for n in range(1, 25)]}]
    app = FastAPI()
    app.include_router(scans.create_router(lambda: actor, lambda: path, lambda a: classes, lambda: store))
    client = TestClient(app)
    paper = _archive(store, actor)
    manual = _archive(store, actor, manual=True)
    regular = teacher_papers.assemble(store, actor.tenant_id, actor.actor_id, teacher_papers.PaperInput(
        title="普通组卷", course_id="junior-math", items=[{"question_id": "junior-math-01", "points": 1}]))
    url = "/teacher/scans"
    params = {"mode": "original", "paper_id": paper["id"], "class_id": "room"}

    def upload(files=None, **changes):
        return client.post(url, data={**params, **changes}, files=files or [_file(200)])

    for changes in ({"paper_id": ""}, {"paper_id": regular["id"]}, {"key": "[]"}, {"version": "1234"},
                    {"sheet_version": "abcd"}, {"original_pages": 0}, {"original_pages": 81}):
        assert upload(**changes).status_code == 422, changes
    assert upload(class_id="forbidden").status_code == 403
    assert upload([_file(150)] * 21, paper_id=manual["id"]).status_code == 422
    assert upload([_file(150)] * 81, paper_id=manual["id"], original_pages=80).status_code == 422
    assert upload(paper_id=manual["id"], original_pages=2).status_code == 422
    assert client.get(url).json()["data"]["items"] == []

    # The middle PDF spans the page boundary between two different students.
    pdf = _encode(_scan(90), "PDF", save_all=True, append_images=[_scan(150)])
    files = [_file(45), ("files", ("two.pdf", pdf, "application/pdf")), _file(210)]
    texts = ["第1题 答：A\n3.答：A\n5.答：B", "2.作答：DC\n5.答：C\n6(C)",
             "1.答：B\n5.答：AB\n6.答：C\n6.答：C", "参考答案\n2.答：CD"]
    with patch.object(scans, "read_photo_text", side_effect=texts):
        response = upload(files, original_pages=2, title="不能覆盖试卷标题")
    assert response.status_code == 200, response.text
    batch = response.json()["data"]
    assert batch["mode"] == "original" and batch["paper_id"] == paper["id"] and not batch["sheet_version"]
    assert batch["page_count"] == 2 and batch["title"] == paper["title"] and batch["total"] == 17
    assert batch["leaf_questions"] == [list(range(1, 7))]*2
    assert batch["key"][1]["answer"] == "CD" and batch["key"][2]["answer"] == ""
    assert batch["key"][2]["reference"] == teacher_papers.answer_notes(paper["items"][2])[0]
    assert batch["key"][3]["criteria"] == teacher_papers.rubric(paper["items"][3])
    first, second = batch["pages"]
    assert first["score"] == 7 and second["score"] == 0
    assert [a["score"] for a in first["answers"]] == [2.5, 3.5, None, None, None, 1]
    assert [a["score"] for a in second["answers"]] == [0, None, None, None, None, None]
    assert "多页" in first["answers"][4]["issue"] and not first["answers"][4]["answer"]
    assert "多个" in second["answers"][4]["issue"] and "重复" in second["answers"][5]["issue"]
    detail = f"{url}/{batch['id']}"
    for page, shades in zip(batch["pages"], [(45, 90), (150, 210)]):
        leaf = f"{detail}/pages/{page['id']}"
        for i, expected in enumerate(shades):
            picture = client.get(leaf, params={"leaf": i})
            assert picture.status_code == 200 and picture.headers["content-type"] == "image/jpeg"
            assert abs(Image.open(BytesIO(picture.content)).getpixel((50, 50))[0]-expected) <= 2
        assert client.get(leaf, params={"leaf": 2}).status_code == 404
    for field in ("actor_id", "tenant_id"):
        previous = getattr(actor, field)
        setattr(actor, field, "other")
        assert upload().status_code == client.get(detail).status_code == client.get(leaf+"?leaf=1").status_code == 404
        setattr(actor, field, previous)
    actor.role = "student"
    assert upload().status_code == client.get(detail).status_code == 403
    actor.role = "teacher"

    review = {"version": 1, "pages": deepcopy(batch["pages"]), "publish": False}
    saved = client.put(detail, json=review).json()["data"]
    assert saved["pages"][0]["answers"][4]["score"] is None
    review.update(version=2, publish=True)
    for i, page in enumerate(review["pages"], 1):
        page.update(student_id=f"s{i}", reviewed=True)
        page["answers"][2]["score"] = 1.5  # Choice without a standard answer is teacher-graded.
        page["answers"][3]["score"] = 3
    assert client.put(detail, json=review).status_code == 422
    for page in review["pages"]:
        for mark in page["answers"]:
            if mark["score"] is None:
                mark["score"] = 0  # Teacher explicitly confirms an unanswered item.
    review["pages"][1]["answers"][1]["score"] = 3.5
    assert client.put(detail, json=review).status_code == 422
    review["pages"][1]["answers"][1].update(answer="CD", score=0)
    published = client.put(detail, json=review).json()["data"]
    assert published["published_at"] and [p["score"] for p in published["pages"]] == [11.5, 8]
    assert len(scans.published_scores(path, "school", ["s1", "s2"])) == 2
    with patch.object(scans, "read_photo_text", side_effect=AssertionError("manual-only OCR")):
        single = upload(paper_id=manual["id"]).json()["data"]
        assert len(single["leaf_questions"]) == 1 and all(a["score"] is None for a in single["pages"][0]["answers"])
        full = upload([_file(200)]*80, paper_id=manual["id"], original_pages=4).json()["data"]
        assert full["page_count"] == 20 and len(full["leaf_questions"]) == 4
    if "--ocr" in sys.argv:
        actual = Image.new("RGB", (1000, 1100), "white")
        ImageDraw.Draw(actual).text((90, 100), "1. 答：A", font=ImageFont.truetype("C:/Windows/Fonts/msyh.ttc", 50),
                                    fill="black")
        result = upload([("files", ("actual.png", _encode(actual), "image/png"))]).json()["data"]
        assert result["pages"][0]["answers"][0]["score"] == 2.5
        print("Windows OCR verified on a real image.")


if __name__ == "__main__":
    with TemporaryDirectory() as temporary:
        check(Path(temporary) / "original-scans.sqlite3")
    print("Original card grouping, grading, review, access control and publication passed.")
