"""Self-paced preview lessons with tenant- and student-scoped checkpoints."""
from __future__ import annotations

import json
import re
import sqlite3
import unicodedata
from contextlib import closing
from datetime import datetime, timezone
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.learning_coach import _grade
from app.preview_content import lessons


class Answer(BaseModel):
    question_id: str = Field(min_length=1, max_length=160)
    response: str = Field(min_length=1, max_length=5000)
    reflection: Literal["understood", "review"] | None = None


class Position(BaseModel):
    seconds: int = Field(ge=0, le=3600)


def _db(path):
    db = sqlite3.connect(path)
    db.row_factory = sqlite3.Row
    db.execute("""CREATE TABLE IF NOT EXISTS student_preview (
        tenant TEXT NOT NULL, student TEXT NOT NULL, lesson TEXT NOT NULL,
        answers TEXT NOT NULL DEFAULT '{}', position INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL,
        PRIMARY KEY (tenant,student,lesson))""")
    return db


def _progress(lesson, answers):
    done = sum(
        q["id"] in answers and (q["grading"] != "reference" or "reflection" in answers[q["id"]])
        for q in lesson["questions"]
    )
    return {"done": done, "total": len(lesson["questions"]), "completed": done == len(lesson["questions"])}


def progress_summary(db_path, tenant_id, student_ids):
    """Started includes completed lessons. Repeated visits count once."""
    totals = {sid: {"started": 0, "completed": 0} for sid in student_ids}
    ids = list(totals)
    if not ids:
        return totals
    with closing(_db(db_path)) as db:
        for index in range(0, len(ids), 500):
            chunk = ids[index:index + 500]
            marks = ",".join("?" for _ in chunk)
            for row in db.execute(f"""SELECT student,lesson,answers FROM student_preview
                    WHERE tenant=? AND student IN ({marks})""", (tenant_id, *chunk)):
                lesson = lessons().get(row["lesson"])
                if lesson:
                    totals[row["student"]]["started"] += 1
                    totals[row["student"]]["completed"] += int(_progress(lesson, json.loads(row["answers"]))["completed"])
    return totals


def _summary(lesson, row):
    answers = json.loads(row["answers"]) if row else {}
    return {
        **{k: lesson[k] for k in ("id", "stage", "subject", "topic", "video")},
        **_progress(lesson, answers), "updated_at": row["updated_at"] if row else None,
    }


def _public_question(q, result=None, *, worked=False):
    item = {k: q[k] for k in ("id", "question_type", "stem", "grading", "options", "figure") if k in q}
    if q.get("listening"):
        item["listening"] = {k: q["listening"][k] for k in ("lang", "audio")}
    if result or worked:
        item.update(answer=q["answer"], explanation=q["analysis"])
        if q.get("listening"):
            item["listening"] = q["listening"]
        if result:
            item.update(result, correct=_grade(q, result["response"]))
    return item


def _detail(lesson, row):
    answers = json.loads(row["answers"])
    example = lesson.get("example")
    return {
        **_summary(lesson, row), "position": row["position"], "guide": lesson["guide"],
        "example": _public_question(example, worked=True) if example else None,
        "questions": [_public_question(q, answers.get(q["id"])) for q in lesson["questions"]],
    }


def _record(lesson, answers, payload):
    q = next((q for q in lesson["questions"] if q["id"] == payload.question_id), None)
    if not q:
        raise HTTPException(404, "本节预习中没有这道题")
    value = payload.response.strip()
    if not value:
        raise HTTPException(422, "请先作答")
    if payload.reflection:
        prior = answers.get(q["id"])
        if q["grading"] != "reference" or not prior or prior["response"] != value:
            raise HTTPException(409, "请先提交作答，再对照参考答案自评")
        prior["reflection"] = payload.reflection
        return
    if q["options"]:
        labels = {opt.split(". ", 1)[0] for opt in q["options"]}
        keys = value.split("、")
        if (len(keys) != len(set(keys)) or not labels.issuperset(keys)
                or (q["grading"] == "choice" and len(keys) != 1)):
            raise HTTPException(422, "请选择有效选项")
    if q["grading"] == "number" and not re.fullmatch(
        r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)", unicodedata.normalize("NFKC", value).replace("−", "-")
    ):
        raise HTTPException(422, "请填写数字，无需单位")
    answers[q["id"]] = {"response": value}


def _ok(data):
    return {"request_id": f"req_{uuid4().hex[:12]}", "code": "OK", "message": "success", "data": data}


def create_router(actor_context, get_db_path, student_workspace_id):
    router = APIRouter(prefix="/student/preview", tags=["课前预习"])

    def owner(student_id: str = "", actor=Depends(actor_context)):
        return actor.tenant_id, student_workspace_id(actor, student_id)

    @router.get("")
    def catalog(scope=Depends(owner)):
        with closing(_db(get_db_path())) as db:
            rows = {r["lesson"]: r for r in db.execute(
                "SELECT * FROM student_preview WHERE tenant=? AND student=?", scope)}
        return _ok([_summary(item, rows.get(key)) for key, item in lessons().items()])

    def checkpoint(lesson_id, scope, payload=None):
        lesson = lessons().get(lesson_id)
        if not lesson:
            raise HTTPException(404, "没有找到这节预习课")
        args = (*scope, lesson_id)
        now = datetime.now(timezone.utc).isoformat()
        lookup = "SELECT * FROM student_preview WHERE tenant=? AND student=? AND lesson=?"
        with closing(_db(get_db_path())) as db, db:
            db.execute("BEGIN IMMEDIATE")
            if payload is None:
                db.execute("""INSERT INTO student_preview (tenant,student,lesson,updated_at) VALUES (?,?,?,?)
                    ON CONFLICT(tenant,student,lesson) DO UPDATE SET updated_at=excluded.updated_at""", (*args, now))
            row = db.execute(lookup, args).fetchone()
            if not row:
                raise HTTPException(409, "请先打开预习课")
            if isinstance(payload, Position):
                if not lesson["video"]:
                    raise HTTPException(422, "本节为图文预习")
                db.execute("UPDATE student_preview SET position=? WHERE tenant=? AND student=? AND lesson=?",
                           (payload.seconds, *args))
                return _ok({"seconds": payload.seconds})
            if isinstance(payload, Answer):
                answers = json.loads(row["answers"])
                _record(lesson, answers, payload)
                db.execute("""UPDATE student_preview SET answers=?,updated_at=?
                    WHERE tenant=? AND student=? AND lesson=?""", (json.dumps(answers, ensure_ascii=False), now, *args))
                row = db.execute(lookup, args).fetchone()
            return _ok(_detail(lesson, row))

    @router.post("/{lesson_id}/start")
    def start(lesson_id: str, scope=Depends(owner)):
        return checkpoint(lesson_id, scope)

    @router.post("/{lesson_id}/answers")
    def answer(lesson_id: str, payload: Answer, scope=Depends(owner)):
        return checkpoint(lesson_id, scope, payload)

    @router.put("/{lesson_id}/position")
    def position(lesson_id: str, payload: Position, scope=Depends(owner)):
        return checkpoint(lesson_id, scope, payload)

    return router
