"""Short, resumable curriculum assessments and the student's personal learning cycle."""
from __future__ import annotations

import json
import random
import re
import sqlite3
import unicodedata
from contextlib import closing
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from uuid import uuid4

from app.curriculum_data import load_catalog
from campus_p3.backend.core.subjects import GRADE_NAMES, normalize_grade
from fastapi import HTTPException
from pydantic import BaseModel, Field


TOPICS = {
    "人教版": {"7": ["有理数运算", "一元一次方程"], "8": ["三角形三边关系", "一次函数解析式"], "9": ["一元二次方程", "圆周角"]},
    "北师大版": {"7": ["有理数运算", "合并同类项"], "8": ["勾股定理", "一次函数解析式"], "9": ["一元二次方程", "相似三角形"]},
}
LESSONS = {
    "有理数运算": ("先判断符号，再算绝对值。异号相加时，用较大的绝对值减去较小的，保留绝对值较大的数的符号。", "气温从 −4 ℃ 上升 7 ℃，最后是 −4 + 7 = 3 ℃。"),
    "一元一次方程": ("等式两边做同一种运算。先消去常数项，再把未知数的系数化为 1，最后代回检查。", "3x + 4 = 19，两边减 4 得 3x = 15，再除以 3 得 x = 5。"),
    "三角形三边关系": ("设两条已知边为 a、b，第三边 x 须满足 |a − b| < x < a + b。两个端点都不能取。", "已知两边为 4 cm 和 7 cm，第三边满足 3 < x < 11，若取整数，最小为 4 cm。"),
    "一次函数解析式": ("从两个点求斜率 k = (y₂ − y₁) ÷ (x₂ − x₁)，再把任意一点代入 y = kx + b 求截距。", "直线经过 (0, 2) 和 (3, 8)，截距 b = 2，斜率 k = (8 − 2) ÷ 3 = 2，得到 y = 2x + 2。"),
    "一元二次方程": ("先把方程右边化为 0，再分解因式。两个因式的积为 0，至少有一个因式等于 0。", "x² − 7x + 12 = (x − 3)(x − 4) = 0，所以 x = 3 或 x = 4。"),
    "圆周角": ("同一条弧所对的圆心角是圆周角的两倍。读题时先确定顶点在哪里、两个角所对的是哪段弧。", "若圆心角 ∠AOB = 80°，点 C 在优弧 AB 上，则 ∠ACB 对着劣弧 AB，等于 40°。"),
    "合并同类项": ("先找字母相同且相同字母指数也相同的项。只把系数相加，字母及其指数保留。", "6x + 3 − 2x = 4x + 3，x 的系数是 4。"),
    "勾股定理": ("先找到直角，再找到直角所对的斜边。两条直角边的平方和等于斜边的平方。", "两条直角边分别为 6 cm 和 8 cm，斜边长的平方为 36 + 64 = 100，所以斜边长为 10 cm。"),
    "相似三角形": ("按顶点的对应顺序写出对应边，保持两个比的方向一致，再用比例求出未知边。", "△ABC ∽ △DEF，AB = 3，DE = 6，BC = 5。第二个三角形的对应边长是第一个的两倍，因此 EF = 10。"),
}


class ProfileInput(BaseModel):
    grade: str
    book: str


def stage_for(grade):
    if grade in ("7", "8", "9"):
        return "初中"
    if grade in ("10", "11", "12"):
        return "高中"
    return ""


def course_for(book):
    return next((c for c in load_catalog()["courses"] if c["id"] == book), None)


def course_questions(course_id):
    return [q for q in load_catalog()["questions"] if q["course_id"] == course_id]


def grading_mode(question):
    if question["options"]:
        if re.fullmatch("[A-H]", question["answer"]):
            return "choice"
        if re.fullmatch(r"[A-H](?:[、,，\s]*[A-H])+", question["answer"]):
            return "multiple"
    return "reference"


def catalog_quiz(pool, topic, seen, rng):
    candidates = [q for q in pool if not topic or q["topic"] == topic]
    if not candidates:
        raise HTTPException(422, "这个考点暂时没有练习")
    rng.shuffle(candidates)
    candidates.sort(key=lambda q: q["stem"] in seen)
    first = candidates[0]
    others = sorted(candidates[1:], key=lambda q: (q["stem"] in seen, q["topic"] == first["topic"]))
    return [{"id": uuid4().hex, "bank_id": q["id"], "topic": q["topic"], "stem": q["stem"],
             "question_type": q["question_type"], "options": q["options"], "answer": q["answer"],
             **({"figure": q["figure"]} if q.get("figure") else {}),
             **({"listening": q["listening"]} if q.get("listening") else {}),
             "grading": grading_mode(q),
             "explanation": q["analysis"]} for q in [first, *others[:1]]]


class QuizInput(BaseModel):
    kind: str
    topic: str = ""


class Submission(BaseModel):
    answers: dict[str, str] = Field(max_length=8)


def _db(path):
    db = sqlite3.connect(path, timeout=10)
    db.row_factory = sqlite3.Row
    db.executescript("""
        CREATE TABLE IF NOT EXISTS coach_profiles (
          tenant TEXT, student TEXT, grade TEXT NOT NULL, book TEXT NOT NULL, PRIMARY KEY(tenant,student));
        CREATE TABLE IF NOT EXISTS coach_quizzes (
          id TEXT PRIMARY KEY, tenant TEXT NOT NULL, student TEXT NOT NULL, grade TEXT NOT NULL,
          book TEXT NOT NULL, kind TEXT NOT NULL, topic TEXT NOT NULL, questions TEXT NOT NULL,
          submitted_at TEXT, answers TEXT);
        CREATE INDEX IF NOT EXISTS coach_quiz_owner ON coach_quizzes(tenant,student,grade,book,submitted_at);
    """)
    return db


def _profile(db, tenant, student):
    row = db.execute("SELECT grade, book FROM coach_profiles WHERE tenant=? AND student=?", (tenant, student)).fetchone()
    if not row:
        return None
    grade, book = normalize_grade(row["grade"]), row["book"]
    if not _supported_profile(grade, book):
        return None
    return {"grade": grade, "book": book}


def _supported_profile(grade, book):
    if grade in TOPICS.get(book, {}):
        return True
    course = course_for(book)
    return bool(grade and course and course["stage"] == stage_for(grade))


def set_profile(path, tenant, student, payload):
    grade = normalize_grade(payload.grade)
    if not _supported_profile(grade, payload.book):
        raise HTTPException(422, "请选择该年级可用的课程")
    with closing(_db(path)) as db, db:
        db.execute("INSERT INTO coach_profiles VALUES (?,?,?,?) ON CONFLICT(tenant,student) DO UPDATE SET grade=excluded.grade,book=excluded.book",
                   (tenant, student, grade, payload.book))


def _make_question(topic, rng):
    a, b = rng.randint(2, 8), rng.randint(2, 9)
    if topic == "有理数运算":
        stem, answer, why = f"清晨气温是 −{a} ℃，随后上升了 {b} ℃。现在是多少摄氏度？", b-a, f"在 −{a} 的基础上加 {b}。"
    elif topic == "一元一次方程":
        c = rng.randint(1, 12)
        stem, answer, why = f"解方程 {a}x + {c} = {a*b+c}，x 的值是多少？", b, f"两边同减 {c} 得到 {a}x = {a*b}，再除以 {a}。"
    elif topic == "三角形三边关系":
        stem, answer, why = f"三角形两边长分别为 {a} cm 和 {a+b} cm，第三边为整数厘米。它最短是多少厘米？", b+1, f"第三边严格大于 {a+b} − {a} = {b}，且小于 {2*a+b}。"
    elif topic == "一次函数解析式":
        c = rng.randint(1, 5)
        stem, answer, why = f"直线 y = kx + b 经过 (0, {b}) 和 ({c}, {a*c+b})，k 等于多少？", a, f"纵坐标差为 {a*c}，横坐标差为 {c}，两者相除求斜率。"
    elif topic == "一元二次方程":
        c = a+b
        stem, answer, why = f"方程 x² − {a+c}x + {a*c} = 0 的较大实根是多少？", c, f"因式分解为 (x − {a})(x − {c}) = 0，比较两个根。"
    elif topic == "圆周角":
        angle = 6*a + b
        stem, answer, why = f"点 C 在圆 O 的优弧 AB 上，劣弧 AB 所对的圆心角为 {2*angle}°。∠ACB 是多少度？", angle, f"这两个角同对劣弧 AB，圆周角等于 {2*angle}° 的一半。"
    elif topic == "合并同类项":
        stem, answer, why = f"合并同类项：{a+b}x + 5 − {a}x。化简后 x 的系数是多少？", b, f"x 的两项是同类项，系数相减得 {a+b} − {a}。"
    elif topic == "勾股定理":
        side1, side2, hyp = rng.choice([(3, 4, 5), (5, 12, 13), (8, 15, 17)])
        x, y = a * side1, a * side2
        stem, answer, why = f"直角三角形的两条直角边长为 {x} cm 和 {y} cm。斜边长多少厘米？", a*hyp, f"斜边长的平方为 {x}² + {y}² = {x*x+y*y}，取正平方根。"
    elif topic == "相似三角形":
        c = rng.randint(2, 5)
        stem, answer, why = f"△ABC ∽ △DEF，AB = {a}，DE = {a*c}，BC = {b}。对应边 EF 的长度是多少？", b*c, f"DE / AB = {c}，所以 EF = BC × {c}。"
    else:
        raise ValueError("未知的诊断知识点")
    return {"id": uuid4().hex, "topic": topic, "stem": stem, "answer": str(answer), "explanation": why}


def _equals(value, expected):
    try:
        return Decimal(unicodedata.normalize("NFKC", value.strip()).replace("−", "-")) == Decimal(expected)
    except (InvalidOperation, ValueError):
        return False


def _grade(q, value):
    if q.get("grading") == "reference":
        return None
    if q.get("grading") == "choice":
        return unicodedata.normalize("NFKC", value).strip().upper() == q["answer"]
    if q.get("grading") == "multiple":
        marks = re.sub(r"[、,，\s]", "", unicodedata.normalize("NFKC", value).upper())
        return bool(re.fullmatch(r"[A-H]+", marks)) and set(marks) == set(re.findall("[A-H]", q["answer"]))
    return _equals(value, q["answer"])


def _public_quiz(row):
    questions = json.loads(row["questions"])
    answers = json.loads(row["answers"]) if row["answers"] else {}
    result = []
    for q in questions:
        item = {k: q[k] for k in ("id", "topic", "stem")}
        item.update({k: q[k] for k in ("options", "grading", "question_type", "bank_id", "figure") if k in q})
        if q.get("listening"):
            media = q["listening"]
            item["listening"] = media if row["submitted_at"] else {k: media[k] for k in ("lang", "audio")}
        if row["submitted_at"]:
            value = answers[q["id"]]
            item.update(answer=q["answer"], explanation=q["explanation"], response=value, correct=_grade(q, value))
        result.append(item)
    return {"id": row["id"], "kind": row["kind"], "date": row["submitted_at"], "questions": result}


def start(path, tenant, student, payload):
    with closing(_db(path)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        profile = _profile(db, tenant, student)
        if not profile:
            raise HTTPException(409, "请先选择年级与课程")
        grade, book = profile["grade"], profile["book"]
        course = course_for(book)
        pool = course_questions(book) if course else []
        topics = list(dict.fromkeys(q["topic"] for q in pool)) if course else TOPICS[book][grade]
        kind, topic = payload.kind, payload.topic
        if kind not in {"diagnosis", "review", "practice"} or (kind == "practice" and topic not in topics):
            raise HTTPException(422, "请选择该年级的练习内容")
        topic = topic if kind == "practice" else ""
        args = (tenant, student, grade, book, kind, topic)
        row = db.execute("""SELECT * FROM coach_quizzes WHERE tenant=? AND student=? AND grade=? AND book=?
                            AND kind=? AND topic=? AND submitted_at IS NULL LIMIT 1""", args).fetchone()
        if not row:
            rng = random.SystemRandom()
            targets = [topic, topic] if topic else topics
            previous = db.execute("""SELECT questions FROM coach_quizzes WHERE tenant=? AND student=? AND grade=? AND book=?
                AND submitted_at IS NOT NULL ORDER BY submitted_at DESC LIMIT 4""", args[:4]).fetchall()
            seen = {q["stem"] for old in previous for q in json.loads(old["questions"])}
            if course:
                questions = catalog_quiz(pool, topic, seen, rng)
            else:
                questions = []
                for target in targets:
                    for _ in range(40):
                        question = _make_question(target, rng)
                        if question["stem"] not in seen:
                            break
                    seen.add(question["stem"])
                    questions.append(question)
            quiz_id = uuid4().hex
            db.execute("INSERT INTO coach_quizzes VALUES (?,?,?,?,?,?,?,?,NULL,NULL)",
                       (quiz_id, *args, json.dumps(questions, ensure_ascii=False)))
            row = db.execute("SELECT * FROM coach_quizzes WHERE id=?", (quiz_id,)).fetchone()
        return _public_quiz(row)


def submit(path, tenant, student, quiz_id, payload):
    with closing(_db(path)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT * FROM coach_quizzes WHERE tenant=? AND student=? AND id=?", (tenant, student, quiz_id)).fetchone()
        if not row:
            raise HTTPException(404, "找不到本次测评")
        if not row["submitted_at"]:
            keys = {item["id"] for item in json.loads(row["questions"])}
            if set(payload.answers) != keys or any(not v.strip() or len(v) > 16000 for v in payload.answers.values()):
                raise HTTPException(422, "请填写每一道题的答案")
            db.execute("UPDATE coach_quizzes SET submitted_at=?,answers=? WHERE id=?",
                       (datetime.now(timezone.utc).isoformat(), json.dumps(payload.answers), quiz_id))
            row = db.execute("SELECT * FROM coach_quizzes WHERE id=?", (quiz_id,)).fetchone()
        return _public_quiz(row)


def report(path, tenant, student):
    with closing(_db(path)) as db:
        profile = _profile(db, tenant, student)
        rows = db.execute("""SELECT * FROM coach_quizzes WHERE tenant=? AND student=? AND submitted_at IS NOT NULL
                             ORDER BY submitted_at DESC""", (tenant, student)).fetchall()
    relevant = [r for r in rows if profile and r["grade"] == profile["grade"] and r["book"] == profile["book"]]
    recent, latest, history = [], {}, []
    by_subject = {}
    courses = {c["id"]: c for c in load_catalog(include_archived=True)["courses"]}
    for row in rows:
        quiz = _public_quiz(row)
        subject = "数学" if row["book"] in TOPICS else courses.get(row["book"], {}).get("subject", row["book"])
        counts = by_subject.setdefault(subject, {"subject": subject, "total": 0, "graded": 0, "correct": 0})
        for q in quiz["questions"]:
            counts["total"] += 1
            counts["graded"] += int(q["correct"] is not None)
            counts["correct"] += int(q["correct"] is True)
            history.append({"answer_record_id": q["id"], "bank_question_id": q.get("bank_id", q["id"]), "question_type": q.get("question_type", "填空题"),
                "content_preview": q["stem"], "knowledge_point_ids": [q["topic"]], "mastery_snapshot": [],
                "topic": q["topic"], "subject_name": subject, "answer_text": q["response"], "is_correct": q["correct"], "created_at": quiz["date"], "used_seconds": 0})
        if profile and row["grade"] == profile["grade"] and row["book"] == profile["book"]:
            graded = [q for q in quiz["questions"] if q["correct"] is not None]
            for topic in dict.fromkeys(q["topic"] for q in graded):
                latest.setdefault(topic, all(q["correct"] for q in graded if q["topic"] == topic))
            if len(recent) < 12:
                recent.append({"id": quiz["id"], "kind": quiz["kind"], "date": quiz["date"],
                    "correct": sum(q["correct"] for q in graded), "total": len(quiz["questions"]), "graded": len(graded),
                    "topics": list(dict.fromkeys(q["topic"] for q in graded if not q["correct"]))})
    last = next((r["submitted_at"] for r in relevant if r["kind"] in {"diagnosis", "review"}), None)
    due = (datetime.fromisoformat(last) + timedelta(days=7)).isoformat() if last else None
    catalog = load_catalog()
    course = course_for(profile["book"]) if profile else None
    if course:
        pool = course_questions(course["id"])
        # Keep one standard example for every topic, alongside the worked examples selected for teaching.
        standard = {q["topic"]: q for q in pool if not q.get("example_title")}
        worked = [q for q in pool if q.get("example_title") or standard.get(q["topic"]) is q]
        lessons = [{"topic": q["topic"], "id": q["id"], "title": q.get("example_title", q["topic"]),
                    "method": "\n".join([q["stem"], *q["options"]]),
                    **({"figure": q["figure"]} if q.get("figure") else {}),
                    **({"listening": q["listening"]} if q.get("listening") else {}),
                    "example": q["answer"] + "　" + q["analysis"]} for q in worked]
    else:
        lessons = [{"topic": t, "method": LESSONS[t][0], "example": LESSONS[t][1]}
                   for t in TOPICS[profile["book"]][profile["grade"]]] if profile else []
    state = {"profile": profile, "books": list(TOPICS), "grades": list(GRADE_NAMES),
             "courses": [{k: c[k] for k in ("id", "subject", "stage", "topics", "question_types")} for c in catalog["courses"]], "recent": recent, "next_review": due,
             "weak": [topic for topic, correct in latest.items() if not correct],
             "lessons": lessons, "by_subject": list(by_subject.values())}
    return state, history
