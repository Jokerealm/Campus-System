"""Build and archive an ordered paper from the curriculum question bank."""

from decimal import Decimal
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from uuid import UUID, uuid4

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Cm, Pt
from fastapi import HTTPException
from pydantic import BaseModel, Field, field_validator

from app.curriculum_data import FIGURES, load_catalog
from app.notebook_docx import clean, setup_print_document
from app.persistence import P2SQLiteStore
from campus_p3.backend.core.subjects import subject_name


class PaperItem(BaseModel):
    question_id: str = Field(min_length=1, max_length=160)
    points: Decimal = Field(gt=0, le=100, decimal_places=2)


class PaperInput(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    course_id: str = Field(min_length=1, max_length=120)
    items: list[PaperItem] = Field(min_length=1, max_length=100)
    request_id: UUID | None = None

    @field_validator("title", mode="before")
    @classmethod
    def single_line_title(cls, value):
        return " ".join(clean(value).split()) if isinstance(value, str) else value


def question_bank(course_id: str = "") -> dict:
    catalog = load_catalog()
    if course_id and not any(c["id"] == course_id for c in catalog["courses"]):
        raise HTTPException(404, detail={"message": "没有找到该学段的课程。"})
    return {
        "sources": catalog["sources"], "courses": catalog["courses"],
        "questions": [q for q in catalog["questions"] if q["course_id"] == course_id],
    }


def _verify_retry(saved: tuple[str, dict], request_hash: str) -> dict:
    if saved[0] != request_hash:
        raise HTTPException(409, detail={"message": "本次保存标识已用于另一份试卷，请重新保存。"})
    return saved[1]


def assemble(store: P2SQLiteStore, tenant: str, teacher: str, draft: PaperInput) -> dict:
    request_id = str(draft.request_id or uuid4())
    request_hash = sha256(draft.model_dump_json(exclude={"request_id"}).encode()).hexdigest()
    if draft.request_id and (prior := store.teacher_paper_request(tenant, teacher, request_id)):
        return _verify_retry(prior, request_hash)

    bank = question_bank(draft.course_id)
    course = next(c for c in bank["courses"] if c["id"] == draft.course_id)
    questions = {q["id"]: q for q in bank["questions"]}
    ordered_ids = [r.question_id for r in draft.items]
    if len(set(ordered_ids)) != len(ordered_ids):
        raise HTTPException(422, detail={"message": "同一份试卷中每道题只能出现一次。"})
    if any(qid not in questions for qid in ordered_ids):
        raise HTTPException(422, detail={"message": "所选题目不在当前学段和学科的题库中。"})

    items = [{**questions[r.question_id], "points": float(r.points)} for r in draft.items]
    sources = set(course["source_ids"]).union(*(q["source_ids"] for q in items))
    summary = {
        "id": uuid4().hex, "title": draft.title, "course_id": draft.course_id,
        "stage": course["stage"], "subject": course["subject"], "created_at": store.now(),
        "question_count": len(items), "total_points": float(sum(r.points for r in draft.items)),
    }
    contents = {"items": items, "sources": [s for s in bank["sources"] if s["id"] in sources]}
    saved = store.save_teacher_paper(tenant, teacher, request_id, request_hash, summary, contents)
    return _verify_retry(saved, request_hash)


def export_word(paper: dict, *, answers: bool) -> bytes:
    doc = Document()
    subject = subject_name(paper["subject"])
    setup_print_document(doc, f"{paper['stage']}{subject} · {'教师卷' if answers else '学生卷'}")
    title = paper["title"]
    doc.core_properties.title = title
    doc.add_paragraph(title, style="Title").alignment = WD_ALIGN_PARAGRAPH.CENTER
    meta = doc.add_paragraph(
        f"{paper['stage']}{subject}    共 {paper['question_count']} 题    满分 {paper['total_points']:g} 分"
    )
    meta.alignment = WD_ALIGN_PARAGRAPH.CENTER
    doc.add_paragraph("班级 __________________    姓名 __________________    得分 __________")

    for n, q in enumerate(paper["items"], 1):
        stem = doc.add_paragraph()
        stem.paragraph_format.space_before = Pt(10)
        stem.add_run(f"{n}.  ").bold = True
        stem.add_run(f"{q['question_type']}（{q['points']:g} 分）  ").bold = True
        stem.add_run(clean(q["stem"]))
        if figure := q.get("figure"):
            picture = doc.add_paragraph()
            picture.alignment = WD_ALIGN_PARAGRAPH.CENTER
            picture.paragraph_format.keep_with_next = bool(q["options"])
            shape = picture.add_run().add_picture(str(FIGURES / Path(figure["file"]).name), width=Cm(10))
            shape._inline.docPr.set("descr", figure["alt"])
        stem.paragraph_format.keep_with_next = bool(q["options"] or figure)
        for i, option in enumerate(q["options"]):
            line = doc.add_paragraph(clean(option))
            line.paragraph_format.left_indent = Cm(0.6)
            line.paragraph_format.space_after = Pt(1)
            line.paragraph_format.keep_with_next = i < len(q["options"]) - 1
        if not q["options"]:
            answer_space = doc.add_paragraph()
            extended = any(kind in q["question_type"] for kind in ("写作", "作文", "作图", "论述"))
            answer_space.paragraph_format.space_after = Pt(65 if extended else 16)

    if answers:
        heading = doc.add_heading("参考答案与解析", level=1)
        heading.paragraph_format.page_break_before = True
        for n, q in enumerate(paper["items"], 1):
            key = doc.add_paragraph()
            key.paragraph_format.keep_with_next = True
            key.add_run(f"{n}.  ").bold = True
            key.add_run(clean(q["answer"]))
            if q.get("listening"):
                transcript = doc.add_paragraph()
                transcript.paragraph_format.left_indent = Cm(0.5)
                transcript.add_run("听力朗读稿  ").bold = True
                transcript.add_run(clean(q["listening"]["script"]))
            note = doc.add_paragraph()
            note.paragraph_format.left_indent = Cm(0.5)
            note.add_run("解析  ").bold = True
            note.add_run(clean(q["analysis"]))
    with BytesIO() as stream:
        doc.save(stream)
        return stream.getvalue()
