import hashlib
import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from campus_p3.backend.students.answer_review import reference_text

from fastapi import HTTPException


def context_of(detail):
    q = detail.get("question") or {}
    stem = reference_text(q.get("stem_html") or "") or q.get("stem_text") or ""
    return {
        "stem": stem.strip(),
        "subject": detail.get("subject", ""),
        "grade": detail.get("grade", ""),
        "topic": detail.get("topic") or q.get("topic", ""),
        "question_type": q.get("question_type", ""),
        "printed_answer": q.get("answer_text", ""),
        "printed_solution": q.get("analysis_text", ""),
        "knowledge_point_ids": sorted(detail.get("confirmed_knowledge_point_ids") or []),
        **({"tentative_tags": True} if q.get("needs_review") is True else {}),
    }


def scope_for(tenant, student, wrong_id, detail):
    digest = hashlib.sha256(
        json.dumps(context_of(detail), ensure_ascii=False, sort_keys=True).encode()
    ).hexdigest()
    return tenant, student, wrong_id, digest


@contextmanager
def connect(path):
    conn = sqlite3.connect(path, timeout=10)
    try:
        with conn:
            conn.execute("""CREATE TABLE IF NOT EXISTS notebook_coach (
                tenant TEXT, student TEXT, wrong_id TEXT, revision TEXT, kind TEXT, token TEXT,
                created_at TEXT NOT NULL, payload TEXT NOT NULL,
                PRIMARY KEY (tenant,student,wrong_id,revision,kind,token))""")
            conn.execute("""CREATE INDEX IF NOT EXISTS notebook_coach_by_student
                            ON notebook_coach(tenant,student,kind,created_at)""")
            yield conn
    finally:
        conn.close()


def records(path, scope, kind):
    with connect(path) as conn:
        rows = conn.execute(
            """SELECT payload FROM notebook_coach WHERE tenant=? AND student=? AND wrong_id=?
            AND revision=? AND kind=? ORDER BY created_at""",
            (*scope, kind),
        ).fetchall()
    return [json.loads(row[0]) for row in rows]


def find(path, scope, kind, token):
    with connect(path) as conn:
        row = conn.execute(
            """SELECT payload,created_at FROM notebook_coach WHERE tenant=? AND student=? AND wrong_id=?
            AND revision=? AND kind=? AND token=?""",
            (*scope, kind, token),
        ).fetchone()
    if not row:
        return None
    payload = json.loads(row[0])
    if kind == "prepare":
        payload["started_at"] = row[1]
    return payload


def persist(path, scope, kind, token, value):
    created_at = datetime.now(timezone.utc).isoformat()
    value = {**value, "created_at": created_at}
    with connect(path) as conn:
        conn.execute(
            """INSERT OR IGNORE INTO notebook_coach VALUES (?,?,?,?,?,?,?,?)""",
            (*scope, kind, token, created_at, json.dumps(value, ensure_ascii=False)),
        )
        row = conn.execute(
            """SELECT payload FROM notebook_coach WHERE tenant=? AND student=? AND wrong_id=?
            AND revision=? AND kind=? AND token=?""",
            (*scope, kind, token),
        ).fetchone()
    stored = json.loads(row[0])
    if stored.get("request_hash") != value.get("request_hash"):
        raise HTTPException(409, detail={"message": "提交内容与先前的请求不同。"})
    return stored


def coach_attempts(db_path, tenant_id, student_id, since=None, before=None):
    query = "SELECT payload FROM notebook_coach WHERE tenant=? AND student=? AND kind='attempt'"
    params = [tenant_id, student_id]
    for date, op in ((since, ">="), (before, "<")):
        if date is None:
            continue
        if isinstance(date, str):
            date = datetime.fromisoformat(date.replace("Z", "+00:00"))
        if date.tzinfo is None:
            date = date.replace(tzinfo=timezone.utc)
        query += f" AND created_at {op} ?"
        params.append(date.astimezone(timezone.utc).isoformat())
    with connect(db_path) as conn:
        rows = conn.execute(query + " ORDER BY created_at DESC", params).fetchall()
    return [json.loads(r[0]) for r in rows]


def coach_export(db_path, tenant_id, student_id, wrong_question_id, detail):
    scope = scope_for(tenant_id, student_id, wrong_question_id, detail)
    return {
        "analysis": find(db_path, scope, "analysis", "current"),
        "preparation": find(db_path, scope, "prepare", "first"),
        "variants": records(db_path, scope, "variant"),
        "attempts": records(db_path, scope, "attempt"),
    }


def claim_preparation(path, scope):
    """Recover abandoned/failed background jobs without running one per export."""
    now = datetime.now(timezone.utc)
    with connect(path) as conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute(
            """SELECT created_at,payload FROM notebook_coach WHERE tenant=? AND student=? AND wrong_id=?
            AND revision=? AND kind='prepare' AND token='first'""",
            scope,
        ).fetchone()
        if row and (
            json.loads(row[1]).get("complete") or datetime.fromisoformat(row[0]) > now - timedelta(minutes=8)
        ):
            return False
        conn.execute(
            "INSERT OR REPLACE INTO notebook_coach VALUES (?,?,?,?,?,?,?,?)",
            (*scope, "prepare", "first", now.isoformat(), '{"complete": false}'),
        )
    return True


def finish_preparation(path, scope, status):
    with connect(path) as conn:
        conn.execute(
            """UPDATE notebook_coach SET payload=? WHERE tenant=? AND student=? AND wrong_id=?
            AND revision=? AND kind='prepare' AND token='first'""",
            (json.dumps(status, ensure_ascii=False), *scope),
        )
