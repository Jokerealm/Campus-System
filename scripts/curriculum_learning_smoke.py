"""Exercise every curriculum course, including unscored work and cross-course history."""
from pathlib import Path
from tempfile import TemporaryDirectory
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT)]
from app import learning_coach as coach
from app.curriculum_data import load_catalog
from campus_p3.backend.core.subjects import SUBJECT_NAMES


def check(path):
    bank = load_catalog()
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
        targeted = coach.start(path, "a", "s", coach.QuizInput(kind="practice", topic=course["topics"][0]))
        assert all(q["topic"] == course["topics"][0] for q in targeted["questions"])
    assert graded and reference and len(history) == graded + reference
    assert sum(s["graded"] for s in state["by_subject"]) == graded
    assert sum(s["total"] for s in state["by_subject"]) == graded + reference
    assert not coach.report(path, "b", "s")[1]
    assert coach._grade({"grading": "multiple", "answer": "A、C"}, "Ｃ，Ａ") is True
    assert coach._grade({"grading": "multiple", "answer": "A、C"}, "A") is False
    print(f"{len(course_map)} courses, {len(questions)} questions; quiz, topic practice, grading and scoped history verified.")


if __name__ == "__main__":
    with TemporaryDirectory() as tmp:
        check(Path(tmp) / "curriculum.sqlite")
