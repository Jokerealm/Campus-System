"""Report projections for the four campus roles. Never return a roster to a family."""
from collections import defaultdict
from contextlib import closing
import json
import sqlite3

from fastapi import APIRouter, Depends
from app import campus_accounts as accounts, learning_coach, scan_grading, student_preview


def _rate(numerator, denominator):
    return round(numerator / denominator, 4) if denominator else None


def _attempts(path, tenant, ids):
    # Class statistics cover locally recorded coaching and notebook practice.
    # Read a batch, not one HTTP request to the personal-report service per student.
    result = {sid: {"answers": 0, "graded": 0, "correct": 0} for sid in ids}

    def add(sid, correct):
        row = result[sid]
        row["answers"] += 1
        row["graded"] += int(correct is not None)
        row["correct"] += int(correct is True)

    with closing(sqlite3.connect(path, timeout=10)) as db:
        tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        for i in range(0, len(ids), 500):
            chunk = ids[i:i + 500]
            where = "tenant=? AND student IN (" + ",".join("?" for _ in chunk) + ")"
            if "coach_quizzes" in tables:
                for sid, questions, answers in db.execute(
                    f"SELECT student,questions,answers FROM coach_quizzes WHERE {where} AND submitted_at IS NOT NULL",
                    (tenant, *chunk)
                ):
                    values = json.loads(answers)
                    for question in json.loads(questions):
                        add(sid, learning_coach._grade(question, values[question["id"]]))
            if "notebook_coach" in tables:
                for sid, payload in db.execute(
                    f"SELECT student,payload FROM notebook_coach WHERE {where} AND kind='attempt'", (tenant, *chunk)
                ):
                    add(sid, json.loads(payload).get("is_correct"))
    return result


def _stats(path, tenant, ids, *, breakdown_for=None, include_practice=True):
    attempts = _attempts(path, tenant, ids) if include_practice else {}
    previews = student_preview.progress_summary(path, tenant, ids)
    scores = defaultdict(list)
    if ids:
        for row in scan_grading.published_scores(path, tenant, ids, breakdown_for=breakdown_for):
            fields = ("title", "class_id", "score", "total", "created_at", "items")
            scores[row["student_id"]].append({k: row[k] for k in fields if k in row})
    return {sid: {**attempts.get(sid, {}), "preview": previews[sid],
                  "scores": sorted(scores[sid], key=lambda s: s["created_at"], reverse=True)} for sid in ids}


def _aggregate(rows):
    scores = [s for r in rows for s in r["scores"] if s["total"] > 0]
    return {
        "count": len(rows),
        "practiced": sum(bool(r["answers"]) for r in rows),
        "answers": sum(r["answers"] for r in rows),
        "accuracy": _rate(sum(r["correct"] for r in rows), sum(r["graded"] for r in rows)),
        "previews": sum(r["preview"]["completed"] for r in rows),
        "published": len(scores),
        "score_rate": _rate(sum(s["score"] / s["total"] for s in scores), len(scores)),
    }


def _group(group, stats, detailed=False):
    students = []
    for student in group["students"]:
        row = stats[student["id"]]
        # Old scans follow their owner, but must not be shared with a new class after transfer.
        scores = [s for s in row["scores"] if s["class_id"] == group["id"]]
        students.append({**student, **row, "scores": scores})
    result = {"id": group["id"], "name": group["name"], **_aggregate(students)}
    if detailed:
        result["students"] = students
    return result


def personal(path, tenant, student_id, directory, *, family=False):
    people = accounts.roster(path, tenant, directory)
    group = next((g for g in accounts.classrooms(people)
                  if any(s["id"] == student_id for s in g["students"])), None)
    ids = [s["id"] for s in group["students"]] if group and family else [student_id]
    stats = _stats(path, tenant, ids, breakdown_for=student_id, include_practice=bool(family and group))
    result = {"class_name": group["name"] if group else "", "preview": stats[student_id]["preview"],
              "scores": stats[student_id]["scores"]}
    if group and family:
        result["class_summary"] = _group(group, stats)
    return result


def create_router(actor_context, get_path, get_roster, personal_report, ok):
    api = APIRouter()

    @api.get("/school/overview")
    def school_overview(actor=Depends(actor_context)):
        if actor.role != "school":
            accounts.fail(403, "请使用校方账号。")
        data = get_roster(actor)
        groups = accounts.classrooms(data)
        ids = [s["id"] for s in accounts.by_role(data, "student")]
        stats = _stats(get_path(), actor.tenant_id, ids)
        return ok({"school": data["name"], "teachers": len(accounts.by_role(data, "teacher")),
                   "parents": len(accounts.by_role(data, "parent")), **_aggregate(stats.values()),
                   "classes": [_group(g, stats) for g in groups]})

    def assigned(actor):
        if actor.role != "teacher":
            accounts.fail(403, "请使用任课教师账号。")
        return accounts.classrooms(get_roster(actor), actor.actor_id)

    @api.get("/teacher/classes")
    def class_summary(actor=Depends(actor_context)):
        groups = assigned(actor)
        ids = list(dict.fromkeys(s["id"] for g in groups for s in g["students"]))
        stats = _stats(get_path(), actor.tenant_id, ids)
        return ok({"classes": [_group(g, stats, True) for g in groups]})

    @api.get("/teacher/class-report")
    def student_report(student_id: str, actor=Depends(actor_context)):
        if not any(s["id"] == student_id for g in assigned(actor) for s in g["students"]):
            accounts.fail(403, "该学生不在当前任教班级。")
        report = personal_report(actor.tenant_id, student_id, 5)
        coach = report.get("coach") or {}
        return ok({"source": report.get("source"), "summary": report["summary"], "mastery": report["mastery"],
                   "weak": coach.get("weak", []), "by_subject": coach.get("by_subject", []),
                   "week": coach.get("week")})
    return api
