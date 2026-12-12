"""Check paper snapshots, teacher-only rubrics and all three Word exports."""
# ruff: noqa: E402
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from io import BytesIO
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4

from docx import Document
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT)]

from app import main, teacher_papers
from app.persistence import P2SQLiteStore
from campus_p2.contracts.p2 import KnowledgeDiagnostic, P2ExamAnalysis, P3SearchRequest, TeachingReport
from campus_p2.p2_teacher import p3_adapter
from campus_p2.p2_teacher.curriculum_practice import topic_code
from campus_p2.p2_teacher.report_exporter import analysis_to_markdown, export_analysis_docx


def check_rubrics():
    questions = {q["id"]: q for q in teacher_papers.load_catalog()["questions"]}
    for q in questions.values():
        answer, note = teacher_papers.answer_notes(q)
        assert answer and note and "评分建议" not in answer and "Award " not in note, q["id"]
        for maximum in (q["points"], .01, .02, 1.01, 17.33, 100):
            rows = teacher_papers.rubric({**q, "points": maximum})
            assert rows and all(r["text"].strip() for r in rows), q["id"]
            scores = [Decimal(str(r["points"])) for r in rows]
            if maximum == int(maximum) and maximum >= len(rows):
                assert all(s == int(s) for s in scores)
            assert all(s > 0 and s == s.quantize(Decimal(".01")) for s in scores), q["id"]
            assert sum(scores) == Decimal(str(maximum)), q["id"]
            if q["options"]:
                assert len(rows) == 1 and answer in rows[0]["text"]
                if "、" in answer:
                    assert "漏选" in rows[0]["text"]
            elif q["question_type"] != "填空题" and q["id"] != "senior-history-05" and maximum >= 1:
                assert len(rows) >= 2 and "结论与参考答案一致" not in rows[-1]["text"], q["id"]
    essay = {**questions["senior-chinese-05"], "points": 7.5}
    assert [r["points"] for r in teacher_papers.rubric(essay)] == [3.75, 2.25, 1.5]
    assert "10 分" not in teacher_papers.answer_notes(essay)[0]
    assert "2 小时 40 分" in teacher_papers.answer_notes(questions["junior-geography-inquiry-02"])[1]
    proof = teacher_papers.rubric(questions["junior-math-inquiry-03"])
    assert any("相似" in c["text"] for c in proof) and any("4.8 cm" in c["text"] for c in proof)

    listening = questions["junior-english-listening-02"]
    paper = {"stage": "初中", "subject": "英语", "title": "听力", "question_count": 1,
             "total_points": listening["points"], "items": [listening]}
    teacher = Document(BytesIO(teacher_papers.export_answers(paper)))
    student = Document(BytesIO(teacher_papers.export_word(paper, answers=False)))
    transcript = listening["listening"]["script"]
    assert transcript in "\n".join(p.text for p in teacher.paragraphs)
    assert transcript not in "\n".join(p.text for p in student.paragraphs)
    paper.update(stage="高中", subject="语文", title="写作", total_points=7.5, items=[essay])
    doc = Document(BytesIO(teacher_papers.export_answers(paper)))
    assert [row.cells[1].text for row in doc.tables[0].rows] == ["分值", "3.75", "2.25", "1.5"]


def check_curriculum_report(directory):
    bank = teacher_papers.load_catalog()
    course = next(c for c in bank["courses"] if c["stage"] == "初中" and c["subject"] == "历史")
    q = next(q for q in bank["questions"] if q["course_id"] == course["id"])
    code = topic_code(course["id"], q["topic"])
    diagnostic = KnowledgeDiagnostic(code=code, name=q["topic"], score_rate=.4, loss_rate=.6, severity="weak",
                                     related_question_nos=["1"], suggestion="")
    request = P3SearchRequest(knowledge_point_codes=[code], limit=5)
    analysis = P2ExamAnalysis(exam_id="e", paper_id="p", class_name="一班", grade="junior_high", subject="history",
                              question_analysis=[], knowledge_diagnostics=[diagnostic], p3_search_requests=[request],
                              teaching_report=TeachingReport(title="历史讲评", summary="", priority_question_nos=[],
                                                            weak_knowledge_points=[], markdown="# 历史讲评"))
    with patch.object(p3_adapter, "_search_p3_http") as search, patch.object(p3_adapter, "_create_practice_pack_http") as sync:
        def recommend(exam):
            return p3_adapter.attach_practice_recommendations(exam, p3_base_url="http://unused")

        enriched = recommend(analysis)
        group = enriched.practice_recommendations[0]
        assert group.source == "curriculum" and q["id"] in [item.bank_question_id for item in group.items]
        assert group.items[0].answer_html and group.items[0].analysis_html and "课标原创练习" in group.items[0].recommend_reason
        md = analysis_to_markdown(enriched)
        assert "参考答案" in md and "解析" in md
        report = Document(export_analysis_docx(enriched, directory / "history.docx"))
        assert q["answer"] in "\n".join(p.text for p in report.paragraphs)
        pack = p3_adapter.create_practice_pack(enriched, p3_base_url="http://unused")
        assert q["id"] in pack.question_ids and pack.source == "curriculum" and pack.needs_p3_sync
        assert not recommend(analysis.model_copy(update={"subject": "physics"})).practice_recommendations[0].items
        assert not recommend(analysis.model_copy(update={"grade": "senior_high"})).practice_recommendations[0].items
        assert recommend(enriched).teaching_report.markdown.count("## 推荐练习题") == 1
        analysis.p3_search_requests[0].exclude_question_ids = [q["id"]]
        assert all(item.bank_question_id != q["id"] for item in recommend(analysis).practice_recommendations[0].items)
        search.assert_not_called()
        sync.assert_not_called()


def check(db_path):
    client = TestClient(main.app)
    actor = main.ActorContext("teacher_alice", "teacher", "school_a", True)
    main.app.dependency_overrides[main.actor_context] = lambda: actor
    papers = "/teacher/papers"
    bank = "/teacher/paper-bank"
    try:
        with patch.object(main, "STORE", P2SQLiteStore(db_path)):
            overview = client.get(bank).json()["data"]
            assert overview["courses"] and overview["sources"] and overview["questions"] == []
            expected = ["语文", "数学", "英语", "历史", "政治", "物理", "化学", "生物", "地理"]
            for stage in ("初中", "高中"):
                assert [c["subject"] for c in overview["courses"] if c["stage"] == stage] == expected
            assert len(overview["courses"]) == 18
            assert client.get(bank, params={"course_id": "senior-french"}).status_code == 404
            course = next(c for c in overview["courses"] if c["stage"] == "初中" and c["subject"] == "数学")
            rows = client.get(bank, params={"course_id": course["id"]}).json()["data"]["questions"]
            assert len(rows) >= 2 and all(q["course_id"] == course["id"] for q in rows)
            examples = {q["id"]: q for q in client.get("/curriculum/tutor-examples").json()["data"]}
            for item in teacher_papers.load_catalog()["questions"]:
                if item.get("example_title"):
                    example = examples[item["id"]]
                    assert example["label"] == item["example_title"] and example["analysis"] == item["analysis"]
            figure_question = next(q for q in rows if q.get("figure"))
            assert client.get(bank, params={"course_id": "missing"}).status_code == 404
            selection = [{"question_id": figure_question["id"], "points": 2.5}, {"question_id": rows[0]["id"], "points": 3}]
            draft = {"title": "数学单元练习", "course_id": course["id"], "items": selection, "request_id": str(uuid4())}
            with ThreadPoolExecutor(2) as pool:
                first, retried = pool.map(lambda _: client.post(papers, json=draft), range(2))
            assert first.status_code == retried.status_code == 200, first.text
            saved = first.json()["data"]
            assert saved == retried.json()["data"] and saved["total_points"] == 5.5 and saved["question_count"] == 2
            for item in saved["items"]:
                assert item["marking"]["criteria"]
                assert sum(Decimal(str(c["points"])) for c in item["marking"]["criteria"]) == Decimal(str(item["points"]))
            assert [q["id"] for q in saved["items"]] == [q["question_id"] for q in selection]
            assert client.post(papers, json={**draft, "title": "另一套卷"}).status_code == 409
            for items in ([], selection + selection, [{"question_id": "missing", "points": 3}],
                          [{"question_id": rows[0]["id"], "points": 0.001}]):
                bad = {**draft, "request_id": str(uuid4()), "items": items}
                assert client.post(papers, json=bad).status_code == 422

        url = f"{papers}/{saved['id']}"
        marking_copy = f"{url}/answers.docx"
        # Reopen the database and make the current catalog unavailable. History reads
        # and retry responses must still come from the originally saved snapshot.
        with patch.object(main, "STORE", P2SQLiteStore(db_path)), \
             patch("app.paper_rubrics._criteria", side_effect=AssertionError("live scoring rules read")), \
             patch.object(teacher_papers, "load_catalog", side_effect=AssertionError("live catalog read")):
            assert client.post(papers, json=draft).json()["data"] == saved
            assert client.get(url).json()["data"] == saved
            history = client.get(papers).json()["data"]["items"]
            assert len(history) == 1 and history[0]["id"] == saved["id"] and "items" not in history[0]
            for show_key in (True, False):
                word = client.get(f"{url}/word", params={"answers": show_key})
                assert word.status_code == 200 and ".docx" in word.headers["Content-Disposition"]
                doc = Document(BytesIO(word.content))
                text = "\n".join(p.text for p in doc.paragraphs)
                assert text.index(figure_question["stem"]) < text.index(rows[0]["stem"])
                assert doc.inline_shapes[0]._inline.docPr.get("descr") == figure_question["figure"]["alt"]
                assert "2.5 分" in text and "满分 5.5 分" in text
                assert ("参考答案与解析" in text) == show_key
                if show_key:
                    assert figure_question["analysis"] in text and rows[0]["answer"] in text
                else:
                    assert figure_question["analysis"] not in text
                    assert "给分要点" not in text
            word = client.get(marking_copy)
            assert word.status_code == 200 and ".docx" in word.headers["Content-Disposition"]
            doc = Document(BytesIO(word.content))
            text = "\n".join(p.text for p in doc.paragraphs)
            assert "参考答案与给分细则" in text and "满分 5.5 分" in text
            assert not doc.inline_shapes and figure_question["stem"] not in text and rows[0]["stem"] not in text
            assert text.index("第 1 题") < text.index("第 2 题")
            for q in saved["items"]:
                answer, note = teacher_papers.answer_notes(q)
                assert answer in text and note in text
            for actor in (main.ActorContext("teacher_alice", "teacher", "school_b", True),
                          main.ActorContext("teacher_bob", "teacher", "school_a", True)):
                assert client.get(papers).json()["data"]["items"] == []
                assert client.get(url).status_code == client.get(f"{url}/word").status_code == 404
                assert client.get(marking_copy).status_code == 404
            actor = main.ActorContext("teacher_alice", "student", "school_a", False)
            assert all(client.get(path).status_code == 403 for path in (bank, papers, url, f"{url}/word", marking_copy))
    finally:
        main.app.dependency_overrides.pop(main.actor_context)


if __name__ == "__main__":
    check_rubrics()
    with TemporaryDirectory() as directory:
        check(Path(directory) / "paper.sqlite3")
        check_curriculum_report(Path(directory))
    print("Teacher paper composition, history, rubrics, Word, identity and curriculum recommendation checks passed.")
