"""Check the preview catalog, answer gating, media, progress and student access."""
# ruff: noqa: E402
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT)]

from app import main, student_preview as preview
from app.curriculum_data import load_catalog
from app.preview_content import lessons


def check_lessons():
    bank = load_catalog()
    topics = {(course["stage"], course["subject"], topic)
              for course in bank["courses"] for topic in course["topics"]}
    data = list(lessons().values())
    assert {(v["stage"], v["subject"], v["topic"]) for v in data if not v["video"]} == topics
    videos = {v["id"] for v in data if v["video"]}
    public = ROOT / "frontend" / "public"
    assert videos == {p.stem for p in (public / "lesson-videos").glob("*.mp4")}
    for lesson in data:
        assert lesson["guide"] and lesson["questions"]
        if lesson["video"]:
            for ext in (".mp4", ".vtt", ".webp"):
                assert (public / "lesson-videos" / (lesson["id"] + ext)).stat().st_size > 0
            assert len(lesson["questions"]) >= 3
        else:
            assert lesson["example"]["stem"] not in [q["stem"] for q in lesson["questions"]]
        answers = {}
        for q in lesson["questions"]:
            item = preview._public_question(q)
            assert not {"answer", "response", "explanation", "analysis", "correct"}.intersection(item)
            if "listening" in item:
                assert "script" not in item["listening"]
                assert (public / item["listening"]["audio"].lstrip("/")).is_file()
            payload = preview.Answer(question_id=q["id"], response=q["answer"])
            preview._record(lesson, answers, payload)
            checked = preview._public_question(q, answers[q["id"]])
            assert checked["answer"] == q["answer"] and checked["explanation"]
            if q["grading"] == "reference":
                assert checked["correct"] is None
                assert not preview._progress(lesson, answers)["completed"]
                payload.reflection = "understood"
                preview._record(lesson, answers, payload)
            else:
                assert checked["correct"] is True
        assert preview._progress(lesson, answers)["completed"]
    print(f"{len(videos)} video lessons and {len(topics)} text lessons checked, "
          f"{sum(len(v['questions']) for v in data)} interactive exercises.")


def check_api(path):
    actor = main.ActorContext("s", "student", "school_a", True)
    main.app.dependency_overrides[main.actor_context] = lambda: actor
    client = TestClient(main.app)
    base = "/student/preview"
    first = base + "/triangle-range"
    assert all(i["updated_at"] is None and "questions" not in i for i in client.get(base).json()["data"])
    assert client.post(first + "/start?student_id=peer").status_code == 403
    assert client.post(base + "/unknown/start").status_code == 404
    assert client.post(first + "/answers", json={"question_id": "tri-count", "response": "13"}).status_code == 409
    start = client.post(first + "/start").json()["data"]
    assert start["done"] == 0 and not start["completed"]
    assert client.put(first + "/position", json={"seconds": 17}).status_code == 200
    for key, value in (("tri-bounds", "C、D"), ("tri-select", "A、A"), ("tri-count", "十三"), ("tri-count", " ")):
        assert client.post(first + "/answers", json={"question_id": key, "response": value}).status_code == 422
    wrong = client.post(first + "/answers", json={"question_id": "tri-bounds", "response": "A"}).json()["data"]
    assert wrong["questions"][0]["correct"] is False and "answer" not in wrong["questions"][1]
    for key, value in (("tri-bounds", "B"), ("tri-select", "C、B"), ("tri-count", "１３")):
        result = client.post(first + "/answers", json={"question_id": key, "response": value}).json()["data"]
    assert result["completed"] and result["done"] == 3 and all(q["correct"] for q in result["questions"])
    reopened = client.post(first + "/start").json()["data"]
    assert reopened["position"] == 17 and reopened["completed"]
    text = base + "/junior-chinese-文学阅读"
    quiz = client.post(text + "/start").json()["data"]
    assert quiz["example"]["explanation"] and "answer" not in quiz["questions"][0]
    for q in quiz["questions"]:
        assert q["grading"] == "reference"
        payload = {"question_id": q["id"], "response": "结合原文分析人物的变化。"}
        rated = {**payload, "reflection": "review"}
        assert client.post(text + "/answers", json=rated).status_code == 409
        awaiting = client.post(text + "/answers", json=payload).json()["data"]
        assert not awaiting["completed"]
        checked = client.post(text + "/answers", json=rated).json()["data"]
    assert checked["completed"] and all(q["reflection"] == "review" for q in checked["questions"])
    actor = main.ActorContext("peer", "student", "school_a", True)
    peer = client.post(first + "/start").json()["data"]
    assert peer["position"] == peer["done"] == 0
    assert preview.progress_summary(path, "school_a", ["s", "peer", "unknown"]) == {
        "s": {"started": 2, "completed": 2}, "peer": {"started": 1, "completed": 0},
        "unknown": {"started": 0, "completed": 0}}
    actor = main.ActorContext("s", "student", "school_b", True)
    assert all(i["updated_at"] is None for i in client.get(base).json()["data"])
    assert preview.progress_summary(path, "school_b", ["s"]) == {"s": {"started": 0, "completed": 0}}
    actor = main.ActorContext("p", "parent", "school_a", True)
    assert client.get(base).status_code == 403
    print("Preview access, grading, self-assessment, resume and class totals passed.")


if __name__ == "__main__":
    check_lessons()
    with TemporaryDirectory() as folder:
        db_path = Path(folder) / "preview.sqlite"
        with patch.object(main, "P2_DB_PATH", db_path), patch.dict(main.app.dependency_overrides):
            check_api(db_path)
