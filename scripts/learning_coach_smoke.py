"""Regression checks for scoring, re-tests and merging P2/P3 student activity."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import sqlite3
import sys
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT)]
from fastapi.testclient import TestClient
from app import main


def check(db):
    client = TestClient(main.app)
    actor = main.ActorContext("child", "student", "school-a", False)
    main.app.dependency_overrides[main.actor_context] = lambda: actor
    reports = lambda: {"summary": {"answer_count": 1, "correct_count": 1, "completed_question_count": 1,
                                    "accuracy_rate": 1, "report_level": "solid"}, "next_actions": [], "recent_answers": []}
    remote_rows = [{"answer_record_id": f"p3-{i}", "created_at": f"2020-01-{i+1:02d}T08:00:00+08:00"}
                   for i in range(5)][::-1]

    def p3(path, *, params, **_):
        if path.endswith("/personal"):
            return reports()
        offset, limit = params["offset"], params["limit"]
        return {"items": remote_rows[offset:offset+limit], "total_count": len(remote_rows)}

    def call(method, path, payload=None):
        res = client.request(method, path, json=payload)
        assert res.status_code == 200, res.text
        return res.json()["data"]

    def quiz(kind, topic=""):
        return call("POST", "/student/coach/quizzes", {"kind": kind, "topic": topic})

    def answer(q, miss_first=False):
        with closing(sqlite3.connect(db)) as conn:
            questions = json.loads(conn.execute("SELECT questions FROM coach_quizzes WHERE id=?", (q["id"],)).fetchone()[0])
        answers = {item["id"]: item["answer"] for item in questions}
        if miss_first:
            answers[questions[0]["id"]] = "999"
        result = call("POST", "/student/coach/quizzes/" + q["id"], {"answers": answers})
        assert result == call("POST", "/student/coach/quizzes/" + q["id"], {"answers": answers})
        return result

    try:
        with patch.object(main, "P2_DB_PATH", db), patch.object(main, "_p3_student_get", side_effect=p3):
            assert client.post("/student/coach/quizzes", json={"kind": "review"}).status_code == 409
            assert client.get("/student/coach?student_id=other").status_code == 403
            for grade in ("7", "8", "9"):
                profile = call("PUT", "/student/coach/profile", {"grade": grade, "book": "人教版"})
                assert len(profile["lessons"]) == 2
                with ThreadPoolExecutor(2) as pool:
                    q, second = list(pool.map(lambda _: quiz("diagnosis"), range(2)))
                assert q == second and all("answer" not in item for item in q["questions"])
                assert client.post("/student/coach/quizzes/" + q["id"], json={"answers": {}}).status_code == 422
                topic = q["questions"][0]["topic"]
                assert answer(q, True)["questions"][0]["correct"] is False
                state = call("GET", "/student/coach")
                assert state["weak"] == [topic] and datetime.fromisoformat(state["next_review"]) > datetime.now(timezone.utc)
                targeted = quiz("practice", topic)
                assert all(item["topic"] == topic for item in targeted["questions"])
                answer(targeted)
                review = quiz("review")
                assert {item["stem"] for item in q["questions"]}.isdisjoint(item["stem"] for item in review["questions"])
                answer(review)
                state = call("GET", "/student/coach")
                assert not state["weak"] and len(state["recent"]) == 3
            report = call("GET", "/student/reports/personal")
            assert report["summary"]["answer_count"] == 19 and report["summary"]["correct_count"] == 16
            assert report["coach"]["week"] == {"answered": 18, "correct": 15, "previous_answered": 0}
            all_rows = call("GET", "/student/practice/history?limit=60")
            pages = [call("GET", f"/student/practice/history?limit=4&offset={i}")["items"] for i in range(0, 24, 4)]
            assert sum(pages, []) == all_rows["items"] and all_rows["total_count"] == 23
            actor = main.ActorContext("parent", "parent", "school-a", False)
            with patch.object(main, "_linked_children", return_value=[{"id": "child"}]):
                assert client.get("/parent/report?student_id=other").status_code == 403
                assert call("GET", "/parent/report?student_id=child")["summary"] == report["summary"]
                assert client.get("/student/coach").status_code == 403
            actor = main.ActorContext("child", "student", "school-b", False)
            assert call("GET", "/student/coach")["profile"] is None
            assert client.post("/student/coach/quizzes/" + q["id"], json={"answers": {}}).status_code == 404
            for grade, topic in (("7", "合并同类项"), ("8", "勾股定理"), ("9", "相似三角形")):
                profile = call("PUT", "/student/coach/profile", {"grade": grade, "book": "北师大版"})
                assert topic in {lesson["topic"] for lesson in profile["lessons"]}
                assert all(row["correct"] for row in answer(quiz("practice", topic))["questions"])
    finally:
        main.app.dependency_overrides.pop(main.actor_context, None)


if __name__ == "__main__":
    with TemporaryDirectory() as directory:
        check(Path(directory) / "coach.sqlite")
    print("Learning coach scoring, history and family access checks passed.")
