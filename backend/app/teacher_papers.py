"""Build and archive an ordered paper from the curriculum question bank."""

from decimal import Decimal
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from uuid import UUID, uuid4

from docx import Document
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor
from fastapi import HTTPException
from pydantic import BaseModel, Field, field_validator

from app import paper_figures
from app.curriculum_data import FIGURES, load_catalog
from app.notebook_docx import clean, setup_print_document
from app.paper_rubrics import answer_notes, rubric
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
    # A later bank update must not change how an already printed paper is marked.
    for item in items:
        answer, notes = answer_notes(item)
        item["marking"] = {"answer": answer, "analysis": notes, "criteria": rubric(item)}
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
        figure = q.get("figure")
        has_drawing = paper_figures.available(q)
        if figure or has_drawing:
            picture = doc.add_paragraph()
            picture.alignment = WD_ALIGN_PARAGRAPH.CENTER
            picture.paragraph_format.keep_with_next = bool(q["options"])
            if figure:
                source = str(FIGURES / Path(figure["file"]).name)
            else:
                source = BytesIO()
                paper_figures.draw(q, 900, 600).save(source, format="PNG")
                source.seek(0)
            shape = picture.add_run().add_picture(source, width=Cm(10 if figure else 7.5))
            shape._inline.docPr.set("descr", figure["alt"] if figure else f"第 {n} 题示意图")
        stem.paragraph_format.keep_with_next = bool(q["options"] or figure or has_drawing)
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
            answer, analysis = answer_notes(q)
            key.add_run(clean(answer))
            if q.get("listening"):
                transcript = doc.add_paragraph()
                transcript.paragraph_format.left_indent = Cm(0.5)
                transcript.add_run("听力朗读稿  ").bold = True
                transcript.add_run(clean(q["listening"]["script"]))
            if analysis:
                note = doc.add_paragraph()
                note.paragraph_format.left_indent = Cm(0.5)
                note.add_run("解析  ").bold = True
                note.add_run(clean(analysis))
    with BytesIO() as stream:
        doc.save(stream)
        return stream.getvalue()


def _points(value):
    return f"{value:.2f}".rstrip("0").rstrip(".")


def _answer_line(doc, label, value, *, keep=True):
    paragraph = doc.add_paragraph()
    paragraph.paragraph_format.keep_with_next = keep
    paragraph.paragraph_format.widow_control = True
    run = paragraph.add_run(label + "　")
    run.bold = True
    run.font.color.rgb = RGBColor.from_string("174D78")
    paragraph.add_run(clean(value))


def _score_table(doc, criteria):
    table = doc.add_table(rows=0, cols=2)
    table.autofit = False
    table.columns[0].width = Cm(14)
    table.columns[1].width = Cm(2.5)
    borders = OxmlElement("w:tblBorders")
    for side in ("top", "bottom", "insideH", "insideV", "left", "right"):
        line = OxmlElement("w:" + side)
        line.set(qn("w:val"), "single")
        line.set(qn("w:sz"), "4")
        line.set(qn("w:color"), "D9D9D9")
        borders.append(line)
    table._tbl.tblPr.append(borders)
    rows = [("给分要点", "分值"), *((c["text"], _points(c["points"])) for c in criteria)]
    for n, values in enumerate(rows):
        row = table.add_row()
        props = row._tr.get_or_add_trPr()
        props.append(OxmlElement("w:cantSplit"))
        if n == 0:
            props.append(OxmlElement("w:tblHeader"))
        for i, cell in enumerate(row.cells):
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            if n == 0:
                shade = OxmlElement("w:shd")
                shade.set(qn("w:fill"), "E8F1F8")
                cell._tc.get_or_add_tcPr().append(shade)
            p = cell.paragraphs[0]
            p.paragraph_format.space_before = p.paragraph_format.space_after = Pt(3)
            p.paragraph_format.line_spacing = 1.1
            p.paragraph_format.keep_with_next = True
            if i == 1:
                p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
            run = p.add_run(clean(values[i]))
            run.bold = n == 0


def export_answers(paper: dict) -> bytes:
    """Separate marking copy, using only the saved questions and their edited points."""
    doc = Document()
    subject = subject_name(paper["subject"])
    title = "参考答案与给分细则"
    setup_print_document(doc, f"{paper['stage']}{subject}　{title}")
    doc.core_properties.title = clean(paper["title"]) + "　" + title
    heading = doc.add_paragraph(title, style="Title")
    heading.alignment = WD_ALIGN_PARAGRAPH.CENTER
    heading.paragraph_format.keep_with_next = True
    name = doc.add_paragraph(clean(paper["title"]))
    name.alignment = WD_ALIGN_PARAGRAPH.CENTER
    name.paragraph_format.keep_with_next = True
    meta = doc.add_paragraph(f"{paper['stage']}{subject}　　共 {paper['question_count']} 题　　"
                             f"满分 {_points(paper['total_points'])} 分")
    meta.alignment = WD_ALIGN_PARAGRAPH.CENTER
    meta.paragraph_format.keep_with_next = True
    if any(not q.get("options") for q in paper["items"]):
        guide = doc.add_paragraph("各项按所列分值独立给分。等价解法和符合题意的其他表述同样认可。")
        guide.paragraph_format.keep_with_next = True
    for n, q in enumerate(paper["items"], 1):
        points = _points(q["points"])
        topic = q.get("topic", "")
        kind = q["question_type"]
        if topic and topic != kind.removesuffix("题"):
            kind += "　" + topic
        label = f"第 {n} 题　{kind}（{points} 分）"
        heading = doc.add_heading(clean(label), level=1)
        heading.paragraph_format.keep_with_next = True
        heading.paragraph_format.keep_together = True
        heading.paragraph_format.space_before = Pt(12)
        heading.runs[0].font.size = Pt(14)
        answer, analysis = answer_notes(q)
        _answer_line(doc, "参考答案", answer)
        criteria = rubric(q)
        if len(criteria) == 1:
            _answer_line(doc, "给分要点", criteria[0]["text"])
        else:
            _score_table(doc, criteria)
        if q.get("listening"):
            _answer_line(doc, "听力朗读稿", q["listening"]["script"])
        if analysis and not (paper.get("imported") and any(c["text"] == analysis for c in criteria)):
            _answer_line(doc, "解析", analysis, keep=False)
    with BytesIO() as stream:
        doc.save(stream)
        return stream.getvalue()
