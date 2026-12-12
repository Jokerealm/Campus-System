"""Review a matched paper, blank card and optional key before archiving them together."""
from decimal import Decimal
from hashlib import sha256
from pathlib import Path
import re
from typing import Literal
from urllib.parse import quote
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Form, HTTPException, Query, Response, UploadFile
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from app import paper_import_parser, paper_layout, paper_sheets, teacher_papers
from app.notebook_docx import clean, DOCX_MEDIA_TYPE

_LABELS = {"paper": "试卷原件", "card": "答题卡原件", "answers": "答案原件"}
_MIME = {".pdf": "application/pdf", ".docx": DOCX_MEDIA_TYPE, ".txt": "text/plain",
         ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}


class ReviewedQuestion(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    number: int = Field(ge=1, le=100, strict=True)
    stem: str = Field(default="", max_length=10000)
    question_type: str = Field(min_length=1, max_length=64)
    options: list[str] = Field(default_factory=list, max_length=16)
    points: Decimal = Field(gt=0, le=100, decimal_places=2)
    answer: str = Field(default="", max_length=6000)
    analysis: str = Field(default="", max_length=10000)
    kind: Literal["choice", "lines", "blank", "grid", "essay", "parts", "fill"]
    rows: int = Field(ge=1, le=80, strict=True)
    parts: list[paper_sheets.Part] = Field(default_factory=list, max_length=12)
    figure_id: str = Field(default="", pattern=r"^(?:[a-f0-9]{16})?$")


class OriginalZone(BaseModel):
    model_config = ConfigDict(extra="forbid")
    page: int = Field(ge=1, le=80, strict=True)
    first: int = Field(ge=1, le=100, strict=True)
    last: int = Field(ge=1, le=100, strict=True)
    ax: float = Field(gt=0, lt=1)
    ay: float = Field(gt=0, lt=1)
    dx: float = Field(gt=0, lt=1)
    dy: float = Field(gt=0, lt=1)


class ReviewedPaper(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=1, max_length=120)
    course_id: str = Field(min_length=1, max_length=120)
    request_id: UUID
    card_pages: int = Field(ge=1, le=80, strict=True)
    items: list[ReviewedQuestion] = Field(min_length=1, max_length=100)
    original_zones: list[OriginalZone] = Field(default_factory=list, max_length=100)

    @field_validator("title", mode="before")
    @classmethod
    def single_line_title(cls, value):
        return " ".join(clean(value).split()) if isinstance(value, str) else value


def _reject(message):
    raise HTTPException(422, detail={"message": message})


def _read_files(paper: UploadFile, card: UploadFile, answers: UploadFile | None = None):
    files = {}
    for slot, upload in (("paper", paper), ("card", card), ("answers", answers)):
        if upload is None:
            continue
        name = re.split(r"[/\\]", upload.filename or "")[-1]
        name = re.sub(r'[\x00-\x1f<>:"|?*\u202a-\u202e\u2066-\u2069]', "_", name)[-180:]
        data = upload.file.read(paper_import_parser.MAX_BYTES + 1)
        if len(data) > paper_import_parser.MAX_BYTES or not data:
            _reject(f"{_LABELS[slot]}不能为空或超过 20 MB。")
        if slot != "answers" and Path(name).suffix.lower() == ".txt":
            _reject("仅参考答案支持 TXT 文件。")
        files[slot] = (name, data)
    return files


def _item(draft, number, paper_id):
    row = draft.items[number-1]
    if row.number != number:
        _reject(f"请按原卷核对第 {number} 题，题号应从 1 开始连续排列。")
    choice = row.kind == "choice"
    q = {
        "id": f"uploaded-{paper_id}-{number}", "course_id": draft.course_id, "topic": "导入试题",
        "question_type": clean(row.question_type), "stem": clean(row.stem) or f"第 {number} 题（见原卷）",
        "points": float(row.points), "answer": clean(row.answer), "analysis": clean(row.analysis),
        "options": [clean(v) for v in row.options] or (list("ABCD") if choice else []),
        "source_ids": [], "import_space": {"kind": row.kind, "rows": 1 if choice else row.rows,
            "parts": [p.model_dump() for p in row.parts] if row.kind == "parts" else []},
    }
    if not choice and q["options"]:
        # Preserve option text for a written response without enabling OMR for it.
        q["stem"] += "\n" + "\n".join(q["options"])
        q["options"] = []
    if choice and q["answer"]:
        key = paper_layout.normalized_choice(q)
        if not key:
            _reject(f"第 {number} 题请选择 A 至 D 的选项组合，或留空由教师评阅。")
        q["answer"] = "、".join(key)
        criteria = teacher_papers.rubric(q)
    else:
        guidance = q["analysis"].removeprefix("给分要点 ").partition("\n解析 ")[0] or (
            "对照参考答案评阅，认可等价作答。" if q["answer"] else "请教师根据原卷评阅。")
        criteria = [{"points": q["points"], "text": guidance}]
    analysis = q["analysis"]
    if analysis.startswith("给分要点 ") and not choice:
        analysis = analysis.partition("\n解析 ")[2]
    q["marking"] = {"answer": q["answer"] or "未提供，教师评阅", "analysis": analysis, "criteria": criteria}
    return q


def _zones(draft, card):
    if not draft.original_zones:
        return []
    if Path(card[0]).suffix.lower() == ".docx":
        _reject("定位原卡填涂区前，请先将答题卡另存为 PDF。")
    _, count = paper_import_parser._read(*card)
    if count != draft.card_pages:
        _reject("定位填涂区时，每份页数须与空白原卡一致。")
    used = set()
    for zone in draft.original_zones:
        span = zone.last - zone.first
        if zone.page > count or span < 0 or zone.last > len(draft.items):
            _reject("请核对原卡填涂区的页码与题号。")
        if (zone.dx-zone.ax < 0.03-1e-8 or (span and zone.dy-zone.ay < span*0.006-1e-8)
                or (not span and abs(zone.ay-zone.dy) > 0.01+1e-8)):
            _reject("请重新定位原卡填涂区，依次点选首题 A 和末题 D 的中心。")
        for n in range(zone.first, zone.last+1):
            if n in used or draft.items[n-1].kind != "choice":
                _reject(f"请检查第 {n} 题，填涂区只能包含未重复定位的选择题。")
            used.add(n)
    return [z.model_dump() for z in draft.original_zones]


def _archive(store, actor, files, draft):
    hashes, originals = [], []
    for slot, (name, data) in files.items():
        try:
            paper_import_parser.validate(name, data)
        except ValueError as exc:
            _reject(_LABELS[slot] + " · " + str(exc))
        originals.append({"slot": slot, "label": _LABELS[slot], "name": name, "size": len(data)})
        hashes.append(sha256(data).hexdigest())
    digest = sha256((draft.model_dump_json(exclude={"request_id"}) + repr(originals) + "".join(hashes)).encode()).hexdigest()
    owner = (actor.tenant_id, actor.actor_id, str(draft.request_id))
    if prior := store.teacher_paper_request(*owner):
        return teacher_papers._verify_retry(prior, digest)

    bank = teacher_papers.question_bank(draft.course_id)
    course = next(c for c in bank["courses"] if c["id"] == draft.course_id)
    paper_id = uuid4().hex
    zones = _zones(draft, files["card"])
    summary = {
        "id": paper_id, "title": draft.title, "course_id": draft.course_id, "stage": course["stage"],
        "subject": course["subject"], "created_at": store.now(), "question_count": len(draft.items),
        "total_points": float(sum(row.points for row in draft.items)), "imported": True,
        "card_pages": draft.card_pages, "original_card_name": files["card"][0],
        "calibrated": bool(zones),
    }
    contents = {"items": [_item(draft, n+1, paper_id) for n in range(len(draft.items))],
                "sources": [], "originals": originals, "original_zones": zones}
    if any(row.figure_id for row in draft.items):
        from app import paper_import_figures
        pictures = {p["id"]: p["png"] for p in paper_import_figures.candidates(files)}
        total = 0
        for row, q in zip(draft.items, contents["items"]):
            if row.figure_id:
                if row.figure_id not in pictures:
                    _reject(f"第 {row.number} 题配图与原件不符，请重新选择。")
                q["import_figure"] = pictures[row.figure_id]
                q["stem"] = re.sub(r"\n?\[图\d+\]$", "", q["stem"]).rstrip() or "见图"
                total += len(q["import_figure"])
                if total > 8 * 1024**2:
                    _reject("所选配图过多，请拆分试卷。")
    snapshot = {**summary, **contents}
    paper_sheets._edition(snapshot, paper_layout.defaults(snapshot))
    saved = store.save_teacher_paper(*owner, digest, summary, contents,
                                     originals={slot: pair[1] for slot, pair in files.items()})
    return teacher_papers._verify_retry(saved, digest)


def create_router(get_store, paper_owner, owned_teacher_paper, ok):
    api = APIRouter()

    @api.post("/teacher/paper-imports/preview")
    def preview(actor=Depends(paper_owner), files=Depends(_read_files)):
        from app import paper_import_figures
        try:
            parsed = paper_import_parser.parse(**files)
            return ok({**parsed, "figures": paper_import_figures.candidates(files)})
        except ValueError as exc:
            _reject(str(exc))

    @api.post("/teacher/paper-imports/card-preview")
    def card_preview(card: UploadFile, page: int = Query(1, ge=1, le=80), actor=Depends(paper_owner)):
        from app import original_omr
        data = card.file.read(paper_import_parser.MAX_BYTES + 1)
        try:
            if paper_import_parser.validate(card.filename or "", data) in (".docx", ".txt"):
                _reject("请使用 PDF 或图片定位填涂区。")
            image = original_omr.preview(data, page)
        except ValueError as exc:
            _reject(str(exc))
        return Response(image, media_type="image/png", headers={"Cache-Control": "private, no-store"})

    @api.post("/teacher/paper-imports")
    def archive(settings: str = Form(...), actor=Depends(paper_owner), files=Depends(_read_files)):
        try:
            draft = ReviewedPaper.model_validate_json(settings)
        except ValidationError as exc:
            loc = exc.errors()[0]["loc"]
            if len(loc) > 1 and loc[0] == "items":
                _reject(f"请核对第 {loc[1]+1} 题的内容与分值，每题 0.01 至 100 分。")
            _reject("请检查试卷名称、课程、答题卡页数和题数，支持 1 至 100 题。")
        return ok(_archive(get_store(), actor, files, draft))

    @api.get("/teacher/papers/{paper_id}/originals/{slot}")
    def original(slot: str, actor=Depends(paper_owner), paper=Depends(owned_teacher_paper)):
        info = next((v for v in paper.get("originals", []) if v["slot"] == slot), None)
        data = get_store().paper_file(actor.tenant_id, actor.actor_id, paper["id"], slot) if info else None
        if data is None:
            raise HTTPException(404, detail={"message": "未找到原件。"})
        name = info["name"]
        return Response(data, media_type=_MIME[Path(name).suffix.lower()], headers={
            "Content-Disposition": "attachment; filename*=UTF-8''" + quote(name, safe=""),
            "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
        })

    return api
