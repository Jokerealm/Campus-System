"""Match a teacher's diagnostic to the same course and topic in the offline question bank."""
from hashlib import sha256
from html import escape

from campus_p2.contracts.p2 import PracticeRecommendationGroup, QuestionRecommendation
from campus_p3.backend.core.subjects import SUBJECT_NAMES


def topic_code(course_id: str, topic: str) -> str:
    return f"course_{course_id}_{sha256(topic.encode()).hexdigest()[:12]}"


def stage_for_grade(grade: str) -> str:
    if grade in {"junior_high", "初中", "7", "8", "9", "初一", "初二", "初三", "七年级", "八年级", "九年级"}:
        return "初中"
    if grade in {"senior_high", "高中", "10", "11", "12", "高一", "高二", "高三", "十年级", "十一年级", "十二年级"}:
        return "高中"
    return ""


def _html(text: str) -> str:
    return "<p>" + escape(text).replace("\n", "<br>") + "</p>"


def curriculum_groups(analysis, catalog: dict) -> list[PracticeRecommendationGroup]:
    stage = stage_for_grade(analysis.grade)
    subject = SUBJECT_NAMES.get(analysis.subject, analysis.subject)
    courses = [c for c in catalog["courses"] if c["subject"] == subject and (not stage or c["stage"] == stage)]
    groups = []
    for diagnostic in analysis.knowledge_diagnostics:
        request = next((r for r in analysis.p3_search_requests if diagnostic.code in r.knowledge_point_codes), None)
        if diagnostic.severity == "stable" or request is None:
            continue
        items = []
        for course in courses:
            for topic in course["topics"]:
                code = topic_code(course["id"], topic)
                mapped = diagnostic.code == code
                # Previously imported exams may use another dictionary. An exact
                # name is meaningful only inside a known stage and subject.
                named = stage and not diagnostic.code.startswith("course_") and diagnostic.name == topic
                if not (mapped or named):
                    continue
                matches = [q for q in catalog["questions"] if q["course_id"] == course["id"]
                           and q["topic"] == topic and q["id"] not in request.exclude_question_ids
                           and (not request.question_type or q["question_type"] == request.question_type)]
                for q in matches:
                    body = _html("\n".join([q["stem"], *q["options"]]))
                    solution = _html(q["analysis"])
                    if listening := q.get("listening"):
                        body += f'<p><a href="{escape(listening["audio"], quote=True)}">播放听力录音</a></p>'
                        solution += _html("听力朗读稿　" + listening["script"])
                    items.append(QuestionRecommendation(
                        bank_question_id=q["id"], source="curriculum",
                        content_html=body, answer_html=_html(q["answer"]), analysis_html=solution,
                        question_type=q["question_type"], knowledge_point_ids=[code], match_score=1,
                        recommend_reason=f"{course['stage']}{subject}课标原创练习，与本次诊断的“{topic}”对应。",
                    ))
        groups.append(PracticeRecommendationGroup(
            knowledge_point_code=diagnostic.code, knowledge_point_id=diagnostic.code,
            knowledge_point_name=diagnostic.name, score_rate=diagnostic.score_rate, loss_rate=diagnostic.loss_rate,
            severity=diagnostic.severity, related_question_nos=diagnostic.related_question_nos,
            items=items[:request.limit], need_ai_generation=len(items) < request.limit, source="curriculum",
        ))
    return groups
