"""Exercise every curriculum course, including unscored work and cross-course history."""
from pathlib import Path
from tempfile import TemporaryDirectory
from contextlib import closing
import json
import random
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT)]
from app import learning_coach as coach
from app.curriculum_data import load_catalog
from campus_p3.backend.core.subjects import SUBJECT_NAMES
from fastapi import HTTPException


def check_practice_coverage(bank):
    """Every active topic should support a full, distinct two-question practice."""
    for course in bank["courses"]:
        pool = [q for q in bank["questions"] if q["course_id"] == course["id"]]
        stems = set()
        for item in pool:
            stem = " ".join(item["stem"].split())
            assert stem not in stems, item["id"]
            stems.add(stem)
            if item["options"]:
                for i, option in enumerate(item["options"]):
                    assert option.startswith(chr(65 + i) + ". "), item["id"]
            mode = coach.grading_mode(item)
            assert coach._grade(dict(item, grading=mode), item["answer"]) is (None if mode == "reference" else True)
            if media := item.get("listening"):
                audio = ROOT / "frontend" / "public" / media["audio"].lstrip("/")
                assert media["script"].strip() and audio.is_file() and audio.stat().st_size > 0, item["id"]
        for topic in course["topics"]:
            quiz = coach.catalog_quiz(pool, topic, set(), random.Random(0))
            assert len({q["bank_id"] for q in quiz}) == 2, (course["id"], topic)
            assert all(q["topic"] == topic for q in quiz)
            public = coach._public_quiz({"questions": json.dumps(quiz), "answers": None, "submitted_at": None,
                                         "id": "preview", "kind": "practice"})
            assert all("answer" not in q and "script" not in q.get("listening", {}) for q in public["questions"])


def check(path):
    bank = load_catalog()
    check_practice_coverage(bank)
    questions = {q["id"]: q for q in bank["questions"]}
    course_map = {c["id"]: c for c in bank["courses"]}
    # Exercise both scoring modes deterministically even if a random quiz contains only one.
    assert coach._grade({"grading": "choice", "answer": "B"}, "ｂ") is True
    assert coach._grade({"grading": "reference", "answer": "参考要点"}, "合理的另一种表述") is None
    graded = reference = 0
    for course in course_map.values():
        assert course["subject"] in SUBJECT_NAMES.values(), course["subject"]
        grade = "8" if course["stage"] == "初中" else "11"
        coach.set_profile(path, "a", "s", coach.ProfileInput(grade=grade, book=course["id"]))
        quiz = coach.start(path, "a", "s", coach.QuizInput(kind="diagnosis"))
        assert quiz == coach.start(path, "a", "s", coach.QuizInput(kind="diagnosis"))
        assert all("answer" not in q and questions[q["bank_id"]]["course_id"] == course["id"] for q in quiz["questions"])
        responses = {q["id"]: questions[q["bank_id"]]["answer"] if q["grading"] != "reference" else
                     "我的论证或实践记录，提交后对照评分要点。" for q in quiz["questions"]}
        result = coach.submit(path, "a", "s", quiz["id"], coach.Submission(answers=responses))
        for q in result["questions"]:
            assert q["answer"] == questions[q["bank_id"]]["answer"] and q["explanation"]
            assert q["correct"] is (None if q["grading"] == "reference" else True)
            graded += q["correct"] is True
            reference += q["correct"] is None
        state, history = coach.report(path, "a", "s")
        assert state["weak"] == [] and state["lessons"] and len(state["recent"]) == 1
        lessons = {lesson["id"]: lesson for lesson in state["lessons"]}
        assert {lesson["topic"] for lesson in lessons.values()} == set(course["topics"])
        for item in questions.values():
            if item["course_id"] == course["id"] and item.get("example_title"):
                lesson = lessons[item["id"]]
                assert lesson["title"] == item["example_title"] and lesson.get("figure") == item.get("figure")
        targeted = coach.start(path, "a", "s", coach.QuizInput(kind="practice", topic=course["topics"][0]))
        assert all(q["topic"] == course["topics"][0] for q in targeted["questions"])
    assert graded and reference and len(history) == graded + reference
    assert sum(s["graded"] for s in state["by_subject"]) == graded
    assert sum(s["total"] for s in state["by_subject"]) == graded + reference
    assert not coach.report(path, "b", "s")[1]
    assert coach._grade({"grading": "multiple", "answer": "A、C"}, "Ｃ，Ａ") is True
    assert coach._grade({"grading": "multiple", "answer": "A、C"}, "A") is False
    # A saved course that is no longer offered keeps its submissions and their
    # original subject. The student can still switch to any available course.
    legacy = next(c for c in load_catalog(include_archived=True)["courses"] if c["id"] == "senior-french")
    with closing(coach._db(path)) as db, db:
        db.execute("INSERT INTO coach_profiles VALUES (?,?,?,?)", ("a", "old", "12", legacy["id"]))
        question = {"id": "q", "topic": "阅读", "stem": "Bonjour", "answer": "A", "explanation": "问候",
                    "grading": "choice"}
        db.execute("INSERT INTO coach_quizzes VALUES (?,?,?,?,?,?,?,?,?,?)",
                   ("old-quiz", "a", "old", "12", legacy["id"], "diagnosis", "", json.dumps([question]),
                    "2026-01-10T01:00:00+00:00", '{"q":"A"}'))
    old_state, history = coach.report(path, "a", "old")
    assert old_state["profile"] is None and history[0]["subject_name"] == legacy["subject"]
    for profile in ({"grade": "高三", "book": legacy["id"]}, {"grade": "1", "book": "人教版"}):
        try:
            coach.set_profile(path, "a", "old", coach.ProfileInput(**profile))
        except HTTPException as exc:
            assert exc.status_code == 422
        else:
            raise AssertionError("Unavailable course or grade was accepted")
    coach.set_profile(path, "a", "old", coach.ProfileInput(grade="高三", book="senior-civics"))
    current, history = coach.report(path, "a", "old")
    assert current["profile"] == {"grade": "12", "book": "senior-civics"} and history[0]["subject_name"] == "法语"
    print(f"{len(course_map)} courses, {len(questions)} questions; quiz, topic practice, grading and scoped history verified.")


if __name__ == "__main__":
    with TemporaryDirectory() as tmp:
        check(Path(tmp) / "curriculum.sqlite")
