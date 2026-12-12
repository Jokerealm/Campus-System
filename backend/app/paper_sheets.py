"""Answer sheets are versioned layouts of immutable, teacher-owned paper snapshots."""
from hashlib import sha256
from io import BytesIO
import json
import re
from typing import Literal
from urllib.parse import quote
from zipfile import ZipFile, ZIP_DEFLATED

from fastapi import APIRouter, Depends, HTTPException, Response
from PIL import Image
from pydantic import BaseModel, ConfigDict, Field, StrictBool, field_validator

from app import paper_figures, paper_layout, teacher_papers
from app.notebook_docx import DOCX_MEDIA_TYPE, clean

# Batch scan budget, independent of the two printed sides per student.
MAX_SHEET_PAGES = 80


class ParagraphStyle(BaseModel):
    model_config = ConfigDict(extra="forbid")
    font: Literal["song", "hei", "kai", "yahei"] = "yahei"
    bold: StrictBool = False
    italic: StrictBool = False
    underline: StrictBool = False
    align: Literal["left", "center", "right"] = "left"


class Part(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["blank", "lines", "grid", "fill"]
    rows: int = Field(ge=1, le=20, strict=True)
    label: str = Field(default="", max_length=32)
    suffix: str = Field(default="", max_length=16)
    style: ParagraphStyle = Field(default_factory=ParagraphStyle)


class Space(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["choice", "lines", "blank", "grid", "essay", "parts", "fill"]
    parts: list[Part] = Field(default_factory=list, max_length=12)
    rows: int = Field(ge=1, le=80, strict=True)
    prompt: str = Field(max_length=60)
    break_before: StrictBool
    style: ParagraphStyle = Field(default_factory=ParagraphStyle)
    font_size: int = Field(default=11, ge=9, le=16, strict=True)
    figure_size: int = Field(default=0, ge=0, le=3, strict=True)


class Layout(BaseModel):
    model_config = ConfigDict(extra="forbid")
    barcode: StrictBool = False
    title: str = Field(min_length=1, max_length=120)
    instructions: str = Field(max_length=180)
    title_style: ParagraphStyle = Field(default_factory=lambda: ParagraphStyle(bold=True, align="center"))
    instruction_style: ParagraphStyle = Field(default_factory=ParagraphStyle)
    title_size: int = Field(default=18, ge=14, le=24, strict=True)
    instruction_size: int = Field(default=11, ge=9, le=16, strict=True)
    paper_size: Literal["auto", "A4", "A3"] = "auto"
    columns: Literal[1, 2, 3, 4]
    spacing: Literal[7, 9, 11]
    items: list[Space] = Field(min_length=1, max_length=100)

    @field_validator("title")
    @classmethod
    def valid_title(cls, value):
        if not value.strip():
            raise ValueError("请填写答题卡标题。")
        return value.strip()


class Preview(BaseModel):
    model_config = ConfigDict(extra="forbid")
    layout: Layout


class Edit(Preview):
    expected_version: str = Field(pattern=r"^[a-f0-9]{16}$")


def _fail(status, message):
    raise HTTPException(status, detail={"message": message})


def _edition(paper, layout):
    if len(layout["items"]) != len(paper["items"]):
        _fail(422, "答题区数量必须与试卷题数一致。")
    for n, (space, question) in enumerate(zip(layout["items"], paper["items"]), 1):
        choice = space["kind"] == "choice"
        if choice != paper_layout.is_choice(question) or (choice and (space["rows"] != 1 or space["parts"])):
            _fail(422, f"第 {n} 题的答题区与试卷题型不匹配。")
        if space["kind"] == "parts" and not space["parts"]:
            _fail(422, f"第 {n} 题请至少保留一个小题。")
        for part in space["parts"]:
            for field in ("label", "suffix"):
                part[field] = " ".join(clean(part[field]).split())
        space["prompt"] = clean(space["prompt"]).strip()
    layout["title"] = clean(layout["title"]).strip()
    if not layout["title"]:
        _fail(422, "请填写答题卡标题。")
    layout["instructions"] = clean(layout["instructions"]).strip()
    try:
        pages = paper_layout.plan(paper, layout)
    except ValueError as exc:
        _fail(422, str(exc))
    # A changed layout must never repurpose an earlier printed QR code.
    snapshot = {"paper_id": paper["id"], "layout": layout, "pages": pages}
    version = sha256(json.dumps(snapshot, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:16]
    return {**snapshot, "version": version}


def current_sheet(store, actor, paper, version=""):
    current = store.paper_sheet(actor.tenant_id, actor.actor_id, paper_id=paper["id"], version=version)
    if current:
        if not version and "paper_size" not in current["layout"]:
            # Upgrade untouched defaults. Keep custom styles, rows, notes and
            # figures as well as the exact geometry for any older printed QR.
            old = current["layout"]
            upgraded = paper_layout.defaults(paper)
            legacy = paper_layout.defaults(paper, legacy=True)
            entries = []
            for base, saved, original in zip(upgraded["items"], old["items"], legacy["items"]):
                item = {**base, **saved}
                if "parts" not in saved and all(saved[k] == original[k] for k in ("kind", "rows")):
                    item.update(kind=base["kind"], rows=base["rows"])
                entries.append(item)
            merged = {**upgraded, **old, "items": entries}
            if old.get("columns") == 2:
                merged["columns"] = upgraded["columns"]
            if old.get("instructions") == "选择题请用深色笔涂满圆圈，其他题在指定区域作答。请保留四角标记和二维码。":
                merged["instructions"] = upgraded["instructions"]
            updated = _edition(paper, Layout.model_validate(merged).model_dump())
            stored = store.save_paper_sheet(updated, expected=current["version"])
            return stored or store.paper_sheet(actor.tenant_id, actor.actor_id, paper_id=paper["id"])
        # Older printed copies have no label area. Expose the switch without
        # allocating a new version or changing a single coordinate.
        current["layout"].setdefault("barcode", False)
        return current
    if version:
        _fail(404, "没有找到这份试卷的指定答题卡版本。")
    default = _edition(paper, paper_layout.defaults(paper))
    return store.save_paper_sheet(default, expected=None)


def _public(sheet, paper, *, preview=False):
    result = {"version": sheet["version"], "pages": [{"numbers": p["numbers"]} for p in sheet["pages"]],
              "paper_size": "A3" if sheet["pages"][0].get("panels") else "A4",
              "adjusted": sheet["pages"][0].get("adjusted", False),
              "fit_warning": paper_layout.fit_warning(sheet["pages"]),
              "regions": [paper_layout.regions(p) for p in sheet["pages"]],
              "text_regions": [paper_layout.text_regions(p) for p in sheet["pages"]],
              "figures": [paper_figures.available(q) for q in paper["items"]]}
    if not preview:
        result.update(layout=sheet["layout"], defaults=paper_layout.defaults(paper))
    return result


def _file(paper, suffix, content, mime):
    title = re.sub(r'[<>:"/\\|?*]', "_", paper["title"])[:90]
    name = quote(title + "_" + suffix, safe="")
    return Response(content, media_type=mime, headers={
        "Content-Disposition": f"attachment; filename*=UTF-8''{name}",
        "Cache-Control": "private, no-store",
    })


def _require_fit(edition):
    if warning := paper_layout.fit_warning(edition["pages"]):
        _fail(422, warning)


def _pdf(paper, edition):
    _require_fit(edition)
    return paper_layout.pdf(paper, edition["layout"], edition["version"], edition["pages"])


def create_router(get_store, paper_owner, owned_teacher_paper, ok):
    api = APIRouter(prefix="/teacher/papers/{paper_id}")

    @api.get("/answers.docx")
    def answers(paper=Depends(owned_teacher_paper)):
        return _file(paper, "参考答案与给分细则.docx", teacher_papers.export_answers(paper), DOCX_MEDIA_TYPE)

    @api.get("/sheet")
    def get_layout(actor=Depends(paper_owner), paper=Depends(owned_teacher_paper)):
        return ok(_public(current_sheet(get_store(), actor, paper), paper))

    @api.put("/sheet")
    def save_layout(body: Edit, paper=Depends(owned_teacher_paper)):
        sheet = _edition(paper, body.layout.model_dump())
        _require_fit(sheet)
        saved = get_store().save_paper_sheet(sheet, body.expected_version)
        if not saved:
            _fail(409, "答题卡已在其他窗口修改。请重新打开最新版本后再编辑。")
        return ok(_public(saved, paper))

    @api.post("/sheet/preview")
    def preview(body: Preview, paper=Depends(owned_teacher_paper)):
        return ok(_public(_edition(paper, body.layout.model_dump()), paper, preview=True))

    @api.post("/sheet/preview/{index}")
    def preview_image(index: int, body: Preview, paper=Depends(owned_teacher_paper)):
        edition = _edition(paper, body.layout.model_dump())
        if index < 0 or index >= len(edition["pages"]):
            _fail(404, "没有找到这页答题卡。")
        image = paper_layout.render(paper, edition["layout"], edition["version"], edition["pages"], index)
        image.thumbnail((2100 if image.width > image.height else 1050, 1500), Image.Resampling.LANCZOS)
        output = BytesIO()
        image.convert("RGB").save(output, format="JPEG", quality=90)
        return Response(output.getvalue(), media_type="image/jpeg", headers={"Cache-Control": "private, no-store"})

    @api.get("/sheet.pdf")
    def download(version: str = "", actor=Depends(paper_owner), paper=Depends(owned_teacher_paper)):
        edition = current_sheet(get_store(), actor, paper, version)
        return _file(paper, "答题卡.pdf", _pdf(paper, edition), "application/pdf")

    @api.get("/sheet.docx")
    def editable_sheet(version: str = "", actor=Depends(paper_owner), paper=Depends(owned_teacher_paper)):
        from app import paper_sheet_word
        edition = current_sheet(get_store(), actor, paper, version)
        _require_fit(edition)
        return _file(paper, "答题卡（可编辑版）.docx", paper_sheet_word.export(paper, edition), DOCX_MEDIA_TYPE)

    @api.get("/package.zip")
    def bundle(actor=Depends(paper_owner), paper=Depends(owned_teacher_paper)):
        edition = current_sheet(get_store(), actor, paper)
        _require_fit(edition)
        output = BytesIO()
        with ZipFile(output, "w", compression=ZIP_DEFLATED) as files:
            files.writestr("01 学生试卷.docx", teacher_papers.export_word(paper, answers=False))
            files.writestr("02 参考答案与给分细则.docx", teacher_papers.export_answers(paper))
            files.writestr("03 答题卡.pdf", _pdf(paper, edition))
            for original in paper.get("originals", []):
                data = get_store().paper_file(actor.tenant_id, actor.actor_id, paper["id"], original["slot"])
                if data is None:
                    _fail(404, "未找到原件，请检查试卷存档。")
                files.writestr("教师原件/" + original["label"] + "." + original["name"].rsplit(".", 1)[-1], data)
        return _file(paper, "整套试卷.zip", output.getvalue(), "application/zip")

    return api
