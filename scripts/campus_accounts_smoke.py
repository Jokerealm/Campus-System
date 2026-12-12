"""Check the four campus roles end to end using disposable schools and no remote services."""
from contextlib import closing
from io import BytesIO
import json
import os
from pathlib import Path
import sqlite3
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT)]


def empty_report(path, *, student_id, tenant_id, params):
    """Stub only the remote P3 call. All local learning and class data use the real routes."""
    assert path == "/api/student/v1/reports/personal"
    assert student_id == params["student_id"] and tenant_id
    return {
        "summary": {"answer_count": 0, "correct_count": 0, "completed_question_count": 0},
        "mastery": {"weak": [], "strong": []}, "next_actions": [], "recent_answers": [],
    }


class Campus:
    def __init__(self, client):
        self.client = client

    def call(self, account, path, method="GET", status=200, **kwargs):
        headers = kwargs.pop("headers", {})
        if account:
            headers["Authorization"] = "Bearer " + account["code"]
        response = self.client.request(method, path, headers=headers, **kwargs)
        assert response.status_code == status, (method, path, status, response.status_code)
        if status == 200:
            payload = response.json()
            assert payload["code"] == "OK"
            return payload["data"]

    def add(self, school, role, name, *targets, status=200):
        payload = {"role": role, "name": name, "targets": targets}
        result = self.call(school, "/school/members", "POST", status, json=payload)
        if result:
            assert bool(result["code"]) == (role != "class")
            return {**result, "name": name, "role": role}

    def update(self, school, account, *targets, active=True, status=200):
        data = {"role": account["role"], "name": account["name"], "targets": targets, "active": active}
        result = self.call(school, "/school/members/" + account["id"], "PUT", status, json=data)
        if result:
            assert result == {"id": account["id"], "code": None}

    def classes(self, teacher):
        return self.call(teacher, "/teacher/classes")["classes"]

    def child_report(self, parent, child, status=200):
        return self.call(parent, "/parent/report", params={"student_id": child["id"]}, status=status)


def learn(api, student, peer):
    lessons = api.call(student, "/student/preview")
    path = "/student/preview/" + lessons[0]["id"]
    lesson = api.call(student, path + "/start", "POST")
    assert not lesson["done"] and lesson["questions"]
    for q in lesson["questions"]:
        assert "answer" not in q
        value = q["options"][0].split(". ", 1)[0] if q["options"] else "1"
        answer = {"question_id": q["id"], "response": value}
        lesson = api.call(student, path + "/answers", "POST", json=answer)
        if q["grading"] == "reference":
            lesson = api.call(student, path + "/answers", "POST", json={**answer, "reflection": "review"})
    assert lesson["completed"]
    assert not api.call(peer, path + "/start", "POST")["done"]

    api.call(student, "/student/coach/profile", "PUT", json={"grade": "7", "book": "人教版"})
    quiz = api.call(student, "/student/coach/quizzes", "POST", json={"kind": "diagnosis"})
    submission = {"answers": {q["id"]: "1000000" for q in quiz["questions"]}}
    url = "/student/coach/quizzes/" + quiz["id"]
    api.call(peer, url, "POST", 404, json=submission)
    api.call(student, url, "POST", json=submission)
    return len(quiz["questions"])


def publish(api, teacher, other, classroom, student, title, score):
    # A teacher-rated response needs no OCR provider, camera or PDF viewer.
    stream = BytesIO()
    Image.new("RGB", (400, 600), "white").save(stream, "PNG")
    fields = {"class_id": classroom["id"], "title": title, "mode": "paper",
              "key": json.dumps([{"answer": "", "points": 10}])}
    files = {"files": ("work.png", stream.getvalue(), "image/png")}
    api.call(other, "/teacher/scans", "POST", 403, data=fields, files=files)
    batch = api.call(teacher, "/teacher/scans", "POST", data=fields, files=files)
    url = "/teacher/scans/" + batch["id"]
    api.call(other, url, status=404)
    api.call(student, url, status=403)
    page = {"id": batch["pages"][0]["id"], "student_id": student["id"], "reviewed": True,
            "answers": [{"answer": "", "score": score}]}
    draft = api.call(teacher, url, "PUT", json={"version": batch["version"], "pages": [page], "publish": False})
    assert not draft["published_at"]
    assert not api.call(student, "/student/reports/personal")["community"]["scores"]
    final = api.call(teacher, url, "PUT", json={"version": draft["version"], "pages": [page], "publish": True})
    assert final["published_at"] and final["pages"][0]["score"] == score
    return url


def check(api):
    school = api.call(None, "/accounts/schools", "POST", json={"name": "测试学校甲"})
    other = api.call(None, "/accounts/schools", "POST", json={"name": "测试学校乙"})
    assert school["tenant_id"] != other["tenant_id"]
    a = api.add(school, "class", "初一一班")
    b = api.add(school, "class", "初一二班")
    remote = api.add(other, "class", a["name"])
    teacher = api.add(school, "teacher", "一班教师", a["id"])
    second = api.add(school, "teacher", "二班教师", b["id"])
    outsider = api.add(other, "teacher", "外校教师", remote["id"])
    child = api.add(school, "student", "本校学生甲", a["id"])
    peer = api.add(school, "student", "同班学生乙", a["id"])
    parent = api.add(school, "parent", "甲的家长", child["id"])
    api.add(school, "class", a["name"], status=409)
    api.add(school, "student", "跨班", a["id"], b["id"], status=422)
    api.add(school, "teacher", "跨校任教", remote["id"], status=422)
    api.add(other, "parent", "跨校监护人", child["id"], status=422)
    api.update(other, child, remote["id"], status=404)
    api.update(school, a, active=False, status=409)

    for account, role in [(school, "school"), (teacher, "teacher"), (child, "student"), (parent, "parent")]:
        session = api.call(account, "/auth/session")
        assert session["actor"]["actor_role"] == role and session["actor"]["tenant_id"] == school["tenant_id"]
        assert session["auth"]["mode"] == "account_code" and account["code"] not in json.dumps(session)
        for owner, path in [("school", "/school/roster"), ("teacher", "/teacher/classes"),
                            ("student", "/student/preview"), ("parent", "/parent/children")]:
            if owner != role:
                api.call(account, path, status=403)
    api.call(None, "/school/roster", status=401, headers={"X-Tenant-Id": school["tenant_id"], "X-School-Id": "principal"})
    api.call(teacher, "/teacher/classes", status=403, headers={"X-Tenant-Id": other["tenant_id"]})
    api.call(child, "/auth/session", status=403, headers={"X-Client-Role": "teacher"})
    api.call(child, "/auth/session", status=403, headers={"X-Student-Id": peer["id"]})
    for path in ("/student/reports/personal", "/student/coach", "/student/preview", "/student/practice/history"):
        api.call(child, path, status=403, params={"student_id": peer["id"]})
    api.child_report(parent, peer, status=403)
    assert api.call(parent, "/parent/children")["children"] == [{"id": child["id"], "name": child["name"]}]
    roster = api.call(school, "/school/roster")
    assert roster["private"] and len(roster["members"]) == 7 and remote["id"] not in json.dumps(roster)
    assert all(not {"digest", "code"}.intersection(m) for m in roster["members"])
    assert [g["id"] for g in api.classes(teacher)] == [a["id"]]
    assert [g["id"] for g in api.classes(second)] == [b["id"]]
    api.call(teacher, "/exams", "POST", 403, json={"name": "其他班考试", "class_ids": [b["name"]]})
    exam = api.call(teacher, "/exams", "POST", json={"name": "课堂练习", "class_ids": [a["name"]]})
    assert api.call(teacher, "/exams/" + exam["exam_id"])["teacher_id"] == teacher["id"]
    assert [item["exam_id"] for item in api.call(teacher, "/exams")["items"]] == [exam["exam_id"]]
    for account in (second, outsider):
        api.call(account, "/exams/" + exam["exam_id"], status=404)
        api.call(account, "/teacher/class-report", params={"student_id": child["id"]}, status=403)

    attempts = learn(api, child, peer)
    scan = publish(api, teacher, second, a, child, "甲的随堂练习", 7.5)
    publish(api, teacher, outsider, a, peer, "乙的独立练习", 8)
    api.call(outsider, scan, status=404)
    api.call(parent, scan, status=403)
    report = api.child_report(parent, child)
    assert report["student_id"] == child["id"] and report["summary"]["answer_count"] == attempts
    private = report["community"]
    assert private["preview"] == {"started": 1, "completed": 1}
    assert [s["score"] for s in private["scores"]] == [7.5]
    assert private["scores"][0]["items"] == [{"response": None, "score": 7.5, "total": 10}]
    aggregate = private["class_summary"]
    assert aggregate["count"] == 2 and aggregate["previews"] == 1 and aggregate["score_rate"] == 0.775
    assert "students" not in aggregate and "teachers" not in aggregate
    for text in (peer["id"], peer["name"], "乙的独立练习", teacher["id"], teacher["name"]):
        assert text not in json.dumps(report, ensure_ascii=False)
    own = api.call(child, "/student/reports/personal")["community"]
    assert own["scores"] == private["scores"] and "class_summary" not in own
    classroom = api.classes(teacher)[0]
    assert all("items" not in score for person in classroom["students"] for score in person["scores"])
    assert classroom["answers"] == attempts and classroom["practiced"] == 1 and classroom["accuracy"] == 0
    assert classroom["published"] == 2 and classroom["score_rate"] == aggregate["score_rate"]
    assert {s["id"] for s in classroom["students"]} == {child["id"], peer["id"]}
    details = "/teacher/class-report?student_id=" + child["id"]
    assert api.call(teacher, details)["summary"]["answer_count"] == attempts
    overview = api.call(school, "/school/overview")
    assert (overview["count"], overview["teachers"], overview["parents"]) == (2, 2, 1)
    assert overview["published"] == 2 and overview["previews"] == 1 and overview["answers"] == attempts
    assert not api.call(other, "/school/overview")["published"]

    # The student's history stays personal. Transferred scores do not enter the new class average.
    api.update(school, child, b["id"])
    api.call(teacher, details, status=403)
    assert api.call(second, details)["summary"]["answer_count"] == attempts
    assert api.classes(teacher)[0]["score_rate"] == 0.8
    moved = api.classes(second)[0]
    assert moved["count"] == 1 and moved["published"] == 0 and not moved["students"][0]["scores"]
    after = api.child_report(parent, child)["community"]
    assert after["class_name"] == b["name"] and after["class_summary"]["score_rate"] is None
    assert after["scores"] == private["scores"]
    api.update(school, parent)
    assert not api.call(parent, "/parent/children")["children"]
    api.child_report(parent, child, status=403)
    api.update(school, parent, child["id"])
    api.update(school, teacher)
    assert not api.classes(teacher) and not api.call(teacher, "/teacher/scans")["items"]
    api.call(teacher, scan, status=404)
    assert not api.call(teacher, "/exams")["items"]
    api.call(teacher, "/exams/" + exam["exam_id"], status=404)

    reset = "/school/members/" + child["id"] + "/reset"
    api.call(other, reset, "POST", 404)
    api.call(teacher, reset, "POST", 403)
    api.update(school, child, b["id"], active=False)
    api.call(child, "/auth/session", status=401)
    api.call(school, reset, "POST", 404)
    api.child_report(parent, child, status=403)
    assert not api.classes(second)[0]["students"]
    api.update(school, child, b["id"])
    replacement = api.call(school, reset, "POST")
    assert replacement["id"] == child["id"] and replacement["code"] != child["code"]
    api.call(child, "/auth/session", status=401)
    return school, replacement, parent, b


def run(path):
    # Configure before importing main: the module opens its exam store at import time.
    from app import main

    assert main.P2_DB_PATH == path
    with patch.object(main, "_p3_student_get", side_effect=empty_report) as remote:
        with TestClient(main.app) as client:
            school, child, parent, group = check(Campus(client))
        assert remote.called
        # Reopen a snapshot to prove that relationships, login codes and records are durable.
        snapshot = path.with_name("restored.sqlite3")
        with closing(sqlite3.connect(path)) as source, closing(sqlite3.connect(snapshot)) as dest:
            source.backup(dest)
            dump = "\n".join(dest.iterdump())
            assert all(user["code"] not in dump for user in (school, child, parent))
        with patch.object(main, "P2_DB_PATH", snapshot), TestClient(main.app) as client:
            api = Campus(client)
            result = api.call(child, "/student/reports/personal")["community"]
            assert result["class_name"] == group["name"] and result["preview"]["completed"] == 1
            assert result["scores"][0]["score"] == 7.5 and api.child_report(parent, child)["student_id"] == child["id"]
            assert api.call(school, "/school/overview")["published"] == 2
            with patch.dict(os.environ, CAMPUS_SCHOOL_REGISTRATION="0"):
                api.call(None, "/accounts/schools", "POST", 403, json={"name": "禁止注册"})


if __name__ == "__main__":
    with TemporaryDirectory() as tmp:
        db = Path(tmp) / "campus.sqlite3"
        with patch.dict(os.environ, CAMPUS_P2_SQLITE_PATH=str(db), CAMPUS_AUTH_REQUIRED="0",
                        CAMPUS_IDENTITY_DIRECTORY_PATH="", CAMPUS_SCHOOL_REGISTRATION="1"):
            run(db)
    print("Campus accounts, role isolation, roster changes, reports, previews, published scores and persistence verified.")
