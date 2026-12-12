"""Tenant-scoped rosters. Directory identities are read-through, issued codes are stored only as digests."""
import hashlib
import json
import secrets
import sqlite3
from contextlib import contextmanager
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field


class SchoolInput(BaseModel):
    name: str = Field(min_length=1, max_length=60)


class MemberInput(SchoolInput):
    role: Literal["class", "teacher", "student", "parent"]
    targets: list[str] = Field(default_factory=list, max_length=200)
    active: bool = True


def fail(status, message):
    raise HTTPException(status, detail={"message": message})


@contextmanager
def database(path, write=False):
    db = sqlite3.connect(path, timeout=10)
    db.row_factory = sqlite3.Row
    try:
        with db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS campus_schools (
                    tenant TEXT PRIMARY KEY, name TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS campus_members (
                    tenant TEXT, role TEXT, id TEXT, name TEXT NOT NULL,
                    targets TEXT NOT NULL, active INTEGER NOT NULL, digest TEXT UNIQUE,
                    PRIMARY KEY (tenant,role,id));
            """)
            if write:
                db.execute("BEGIN IMMEDIATE")
            yield db
    finally:
        db.close()


def _digest(code):
    return hashlib.sha256(code.encode()).hexdigest()


def _code():
    return "cs1." + secrets.token_urlsafe(32)


def resolve(path, code):
    with database(path) as db:
        row = db.execute("SELECT id, role, tenant, name FROM campus_members WHERE digest=? AND active=1",
                         (_digest(code),)).fetchone()
    if not row:
        fail(401, "登录码无效或账号已停用，请联系校方。")
    return dict(row)


def check_legacy(path, tenant, role, actor_id):
    # Plain identity headers can never select an issued account or enter a private school.
    with database(path) as db:
        if db.execute("SELECT 1 FROM campus_schools WHERE tenant=?", (tenant,)).fetchone():
            fail(401, "请使用本校账号登录码。")
        row = db.execute("SELECT digest, active FROM campus_members WHERE tenant=? AND role=? AND id=?",
                         (tenant, role, actor_id)).fetchone()
        if row and (row["digest"] or not row["active"]):
            fail(401, "请使用有效的账号登录码。")


def _name(value):
    value = value.strip()
    if not value:
        fail(422, "名称不能为空。")
    return value


def _roster(db, tenant, directory):
    school = db.execute("SELECT name FROM campus_schools WHERE tenant=?", (tenant,)).fetchone()
    members = {}
    if school:
        title = school["name"]
    else:
        school_entry = next((t for t in directory.get("tenants", []) if t.get("tenant_id") == tenant), {})
        title = school_entry.get("name") or tenant
        for group in school_entry.get("classes", []):
            members["class", group["id"]] = {"id": group["id"], "name": group["name"], "role": "class",
                                              "active": True, "targets": [], "issued": False}
        for user in directory.get("users", []):
            if not isinstance(user, dict) or user.get("tenant_id") != tenant or user.get("active", True) is False:
                continue
            role, key = user.get("role"), user.get("actor_id")
            if role not in ("parent", "teacher", "student") or not key:
                continue
            targets = user.get("student_ids" if role == "parent" else "class_ids", [])
            if not isinstance(targets, list) or not all(isinstance(t, str) for t in targets):
                fail(503, "账号目录中的绑定关系必须为字符串数组。")
            members[role, key] = {"id": key, "role": role, "name": user.get("display_name") or key,
                                  "active": True, "targets": targets, "issued": False}
    for row in db.execute("SELECT * FROM campus_members WHERE tenant=? AND role!='school' ORDER BY rowid", (tenant,)):
        role, key = row["role"], row["id"]
        if row["digest"] is None and role != "class" and (role, key) not in members:
            continue  # Removed or deactivated in the external directory.
        members[role, key] = {"id": key, "role": role, "name": row["name"],
                              "active": bool(row["active"]), "targets": json.loads(row["targets"]),
                              "issued": bool(row["digest"])}
    return {"name": title, "private": bool(school), "members": list(members.values())}


def roster(path, tenant, directory):
    with database(path) as db:
        return _roster(db, tenant, directory)


def by_role(data, role):
    return [m for m in data["members"] if m["role"] == role and m["active"]]


def _brief(member):
    return {"id": member["id"], "name": member["name"]}


def children(data, parent_id):
    ids = next((p["targets"] for p in by_role(data, "parent") if p["id"] == parent_id), [])
    return [_brief(s) for s in by_role(data, "student") if s["id"] in ids]


def classrooms(data, teacher_id=None):
    groups = by_role(data, "class")
    teachers = by_role(data, "teacher")
    if teacher_id is not None:
        allowed = next((t["targets"] for t in teachers if t["id"] == teacher_id), [])
        groups = [g for g in groups if g["id"] in allowed]
    students = by_role(data, "student")
    return [{**_brief(g), "students": [_brief(s) for s in students if g["id"] in s["targets"]],
             "teachers": [_brief(t) for t in teachers if g["id"] in t["targets"]]} for g in groups]


def _put(db, tenant, role, key, name, targets, active, code):
    db.execute("""INSERT INTO campus_members(tenant,role,id,name,targets,active,digest) VALUES(?,?,?,?,?,?,?)
                  ON CONFLICT(tenant,role,id) DO UPDATE SET name=excluded.name, targets=excluded.targets,
                  active=excluded.active, digest=COALESCE(excluded.digest,campus_members.digest)""",
               (tenant, role, key, _name(name), json.dumps(targets), active, _digest(code) if code else None))


def create_router(actor_context, path, directory, ok, allow_registration):
    api = APIRouter()

    def principal(actor=Depends(actor_context)):
        if actor.role != "school":
            fail(403, "仅校方账号可以管理绑定。")
        return actor

    @api.post("/accounts/schools")
    def create_school(body: SchoolInput):
        if not allow_registration():
            fail(403, "当前部署不允许自助创建学校。")
        tenant = "school_" + secrets.token_hex(10)
        code = _code()
        with database(path(), True) as db:
            db.execute("INSERT INTO campus_schools VALUES (?,?)", (tenant, _name(body.name)))
            _put(db, tenant, "school", "principal", "校长", [], True, code)
        return ok({"code": code, "tenant_id": tenant})

    @api.get("/school/roster")
    def list_members(actor=Depends(principal)):
        return ok(roster(path(), actor.tenant_id, directory()))

    def save(actor, body, key=None):
        tenant, role = actor.tenant_id, body.role
        with database(path(), True) as db:
            data = _roster(db, tenant, directory())
            current = next((m for m in data["members"] if m["role"] == role and m["id"] == key), None)
            if key and not current:
                fail(404, "账号或班级不存在。")
            if role == "class" and any(g["name"] == body.name.strip() and g["id"] != key
                                       for g in by_role(data, "class")):
                fail(409, "本校已有同名班级。")
            targets = list(dict.fromkeys(body.targets))
            if role == "class" and targets or role == "student" and len(targets) > 1:
                fail(422, "学生只能加入一个行政班。")
            target_role = "student" if role == "parent" else "class"
            if not set(targets).issubset({m["id"] for m in by_role(data, target_role)}):
                fail(422, "只能绑定本校有效的班级或学生。")
            if role == "class" and not body.active and any(key in m["targets"] for m in data["members"]
                                                           if m["role"] in ("student", "teacher")):
                fail(409, "请先解除该班级的教师和学生绑定。")
            code = _code() if role != "class" and key is None else None
            key = key or (role + "_" + secrets.token_hex(8))
            _put(db, tenant, role, key, body.name, targets, body.active, code)
        return ok({"id": key, "code": code})

    @api.post("/school/members")
    def add(body: MemberInput, actor=Depends(principal)):
        return save(actor, body)

    @api.put("/school/members/{member_id}")
    def update(member_id: str, body: MemberInput, actor=Depends(principal)):
        return save(actor, body, member_id)

    @api.post("/school/members/{member_id}/reset")
    def rotate(member_id: str, actor=Depends(principal)):
        code = _code()
        with database(path(), True) as db:
            count = db.execute("""UPDATE campus_members SET digest=? WHERE tenant=? AND id=? AND
                                  digest IS NOT NULL AND active=1 AND role NOT IN ('school','class')""",
                               (_digest(code), actor.tenant_id, member_id)).rowcount
            if not count:
                fail(404, "当前账号不支持重置登录码。")
        return ok({"id": member_id, "code": code})

    return api
