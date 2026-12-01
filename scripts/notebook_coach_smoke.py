"""Exercise a notebook revision, its diagrams and its persisted student/parent report rows."""
# ruff: noqa: E402 -- execute this standalone check from the repository root.

from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import sys

import httpx

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT)]

from fastapi.testclient import TestClient
from app import main, notebook_coach as coach
from app.coach_geometry import construct


def circle_proof():
    params = {
        "points": {"A": [-5, 0], "B": [5, 0], "C": [3, 4], "O": [0, 0]},
        "edges": ["AB", "BC", "AC"],
        "circles": ["OA"],
        "givens": [{"kind": "midpoint", "refs": "OAB"}, {"kind": "on_circle", "refs": "COA"}],
        "goal": {"kind": "perpendicular", "refs": "ACBC"},
        "topic": "圆周角定理",
        "question_type": "证明题",
        "solution": "由中点条件，AB 是圆 O 的直径。C 是圆上另一点，故直径所对的圆周角 ACB 为直角。",
    }

    def draw():
        return construct(params, "圆周角定理", "证明题", "seed")

    item = draw()
    assert item["answer"] == "AC⊥BC。" and len(item["diagram"]["circles"]) == 1
    assert coach.diagram_png(item["diagram"]).startswith(b"\x89PNG")
    params["points"]["C"] = [2, 4]
    try:
        draw()
    except ValueError:
        return
    raise AssertionError("inconsistent diagram accepted")


def check(path):
    case = {
        "wrong_question_id": "photo",
        "student_id": "s",
        "status": "confirmed",
        "subject": "math",
        "grade": "8",
        "topic": "勾股定理",
        "confirmed_knowledge_point_ids": ["pythagoras"],
        "question": {
            "stem_text": "直角三角形两条直角边为 3 和 4，求斜边。",
            "question_type": "填空题",
            "answer_text": "5",
            "analysis_text": "3²+4²=25，取正根得 5。",
        },
    }
    owner = main.ActorContext("s", "student", "tenant", False)
    client = TestClient(main.app)
    main.app.dependency_overrides[main.actor_context] = lambda: owner
    url = "/student/wrong-questions/photo/coach"

    def post(action, token, **params):
        return client.post(url, json={"action": action, "token": token, **params})

    def body(response):
        assert response.status_code == 200, response.text
        return response.json()["data"]

    def unavailable():
        raise httpx.ConnectError("photo unavailable")

    try:
        with (
            patch.object(main, "P2_DB_PATH", path),
            patch.object(main, "_prepare_notebook_entry") as enqueue,
            patch.object(main, "_p3_student_get", return_value=case),
            patch.object(coach, "_model_settings", return_value=("", "", "")),
        ):
            first = coach.ensure_initial_coaching(path, "tenant", "s", "photo", case, unavailable)
            assert first == {"analysis": True, "variant": True, "errors": []}
            with patch.object(coach, "infer", side_effect=AssertionError("duplicate background generation")):
                assert first == coach.ensure_initial_coaching(path, "tenant", "s", "photo", case)
            state = body(client.get(url))
            assert state["preparation"] == "done" and state["analysis"]["source"] == "原题参考解析"
            variant = state["variants"][0]
            assert (
                "answer" not in variant
                and "solution" not in variant
                and len(variant["diagram"]["edges"]) == 3
            )
            key = body(post("solution", "show", question_id=variant["id"]))
            assert key["solution"] and int(key["answer"]) > 0

            def submit(token, answer, used_seconds):
                return post(
                    "answer", token, question_id=variant["id"], message=answer, used_seconds=used_seconds
                )

            miss = body(submit("one", "0", 17))
            assert miss["is_correct"] is False and miss == body(submit("one", "0", 19))
            assert submit("one", key["answer"], 17).status_code == 409
            hit = body(submit("two", key["answer"], 22))
            assert hit["is_correct"] and hit["used_seconds"] == 22

            with patch.object(main, "get_student_wrong_photo", side_effect=coach._error(404, "missing")):
                assert post("photo_answer", "photo_grade").status_code == 422
            assert post("ask", "ask1", message="第一步该怎么想？").status_code == 503
            with patch.object(
                coach, "infer", return_value={"reply": "先辨认直角边 3、4，再将它们平方相加。"}
            ):
                followup = body(post("ask", "ask1", message="第一步该怎么想？"))
            assert body(client.get(url))["chat"][0]["reply"] == followup["reply"]
            assert post("solution", "unrelated", question_id="another").status_code == 404
            exported = coach.coach_export(path, "tenant", "s", "photo", case)
            assert exported["variants"][0]["answer"] == key["answer"] and exported["attempts"] == [miss, hit]
            since = datetime.now(timezone.utc) - timedelta(hours=1)
            assert [r["used_seconds"] for r in coach.coach_attempts(path, "tenant", "s", since=since)] == [
                22,
                17,
            ]
            assert coach.coach_attempts(path, "tenant", "s", before=since) == []
            assert coach.coach_attempts(path, "other", "s") == []
            assert client.get(url + "?student_id=other").status_code == 403
            owner = main.ActorContext("parent", "parent", "tenant", False)
            assert client.get(url).status_code == 403
            owner = main.ActorContext("other", "student", "tenant", False)
            assert client.get(url).status_code == 404
            owner = main.ActorContext("s", "student", "tenant", False)
            case["status"] = "pending"
            assert client.get(url).status_code == 409
            case["status"] = "confirmed"
            case["question"]["stem_html"] = "<p>核对后：两条直角边为 5、12。</p>"
            fresh = body(client.get(url))
            assert not fresh["variants"] and fresh["preparation"] == "processing"
            enqueue.assert_called_once_with("tenant", "s", "photo")
            assert len(coach.coach_attempts(path, "tenant", "s")) == 2
            case["question"]["needs_review"] = True
            case["topic"] = "三角形内角和"
            model = {
                "complete": True,
                "topic": "勾股定理",
                "question_type": "填空题",
                "steps": ["5²+12²=169。"],
                "answer": "13",
            }
            with patch.object(coach, "infer", return_value=model):
                assert coach.ensure_initial_coaching(path, "tenant", "s", "photo", case)["variant"]
            automatically_tagged = body(client.get(url))
            assert (
                automatically_tagged["analysis"]["topic"]
                == automatically_tagged["variants"][0]["topic"]
                == "勾股定理"
            )
            case["question"]["needs_review"] = False
            with patch.object(coach, "infer", return_value=model):
                assert coach.ensure_initial_coaching(path, "tenant", "s", "photo", case)["variant"]
            human_tagged = body(client.get(url))
            assert human_tagged["analysis"]["topic"] == human_tagged["variants"][0]["topic"] == "三角形内角和"
    finally:
        main.app.dependency_overrides.pop(main.actor_context, None)


if __name__ == "__main__":
    circle_proof()
    with TemporaryDirectory() as directory:
        check(Path(directory) / "coach.sqlite")
    print("Notebook coaching access, diagrams, retries, export and reporting passed.")
