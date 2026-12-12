"""Teacher-owned scan batches, local recognition and reviewed score publication."""
from __future__ import annotations

import json
import re
import sqlite3
import subprocess
import threading
import unicodedata
from contextlib import closing
from datetime import datetime, timezone
from decimal import Decimal
from functools import lru_cache
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Literal
from uuid import uuid4

import cv2
import numpy as np
import pypdfium2 as pdfium
from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from PIL import Image, ImageDraw, ImageFont, ImageOps
from pydantic import BaseModel, Field, StrictBool, TypeAdapter, ValidationError, field_validator

from app import duplex_scan, exam_barcodes, original_omr, paper_layout, teacher_papers
from app.paper_sheets import MAX_SHEET_PAGES
from app.photo_recognition import read_photo_text

MAX_PAGES = 20
MAX_FILE = 20 * 1024 * 1024
MAX_BATCH = 80 * 1024 * 1024
MAX_SIDE = 2400
# PDFium is not thread-safe, even for different documents.
_PDF_LOCK = threading.Lock()

# One A4 sheet, rendered at 200 dpi. Marker IDs define orientation even for a
# rotated photo. Never estimate a missing corner from the edge of a desk.
WIDTH, HEIGHT = 1654, 2339
MARK_SIZE = 108
MARKERS = {11: (82, 82), 17: (WIDTH-190, 82), 29: (WIDTH-190, HEIGHT-190), 37: (82, HEIGHT-190)}
ARUCO = cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_4X4_50)
CHOICES = "ABCD"
QUESTIONS = 40
_CHECK_OCR = "请核对文字识别"
_CHECK_OMR = "请核对原卡填涂"
_UNREAD = "未识别"


def _bubble(number: int, choice: int):
    """Zero-based question and option to card coordinates."""
    return 340 + 700 * (number // 20) + 126 * choice, 473 + 82 * (number % 20)


def _card_image():
    page = Image.new("L", (WIDTH, HEIGHT), 255)
    draw = ImageDraw.Draw(page)
    for marker, (x, y) in MARKERS.items():
        pixels = cv2.aruco.generateImageMarker(ARUCO, marker, MARK_SIZE)
        page.paste(Image.fromarray(pixels), (x, y))
    font_path = next((str(f) for f in (
        Path("C:/Windows/Fonts/msyh.ttc"),
        Path("/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"),
        Path("/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc"),
        Path("/System/Library/Fonts/PingFang.ttc"),
    ) if f.is_file()), None)

    @lru_cache(maxsize=8)
    def font(size):
        return ImageFont.truetype(font_path, size) if font_path else ImageFont.load_default(size=size)

    def label(x, y, value, size, shade=20):
        draw.text((x, y), value, font=font(size), anchor="mm", fill=shade)

    label(WIDTH//2, 130, "Campus   /   选择题答题卡" if font_path else "Campus   /   Answer Sheet", 55)
    fields = ("姓名", "班级", "学号") if font_path else ("Name", "Class", "ID")
    for idx, name in enumerate(fields):
        x = 218 + 442 * idx
        label(x, 264, name, 32)
        draw.line((x+64, 287, x+318, 287), fill=65, width=2)
    label(WIDTH//2, 357,
          "使用深色笔涂满圆圈，按题号作答。请保留四角定位标记。" if font_path
          else "Fill each circle completely in dark ink. Keep all four corner markers visible.", 29, 55)
    for i in range(QUESTIONS):
        x, y = _bubble(i, 0)
        if i % 5 == 0:
            draw.rounded_rectangle((x-187, y-41, x+457, y+365), radius=17, outline=155, width=2)
        label(x-126, y, str(i+1), 33)
        for k, letter in enumerate(CHOICES):
            bx, by = _bubble(i, k)
            label(bx-46, by, letter, 26, 65)
            draw.ellipse((bx-23, by-23, bx+23, by+23), outline=35, width=3)
    label(WIDTH//2, HEIGHT-130, "Campus     /     01 — 40" if font_path else "Campus     /     01 - 40", 27, 90)
    return page


@lru_cache(maxsize=1)
def _template_pdf():
    stream = BytesIO()
    _card_image().save(stream, format="PDF", resolution=200.0, quality=96, title="Campus Answer Sheet")
    return stream.getvalue()


def _marker_boxes(gray):
    """Keep repeated IDs: the same four markers appear on both halves of A3."""
    params = cv2.aruco.DetectorParameters()
    params.cornerRefinementMethod = cv2.aruco.CORNER_REFINE_SUBPIX
    detector = cv2.aruco.ArucoDetector(ARUCO, params)
    corners, ids, _ = detector.detectMarkers(gray)
    return [] if ids is None else [(int(mid), box[0]) for mid, box in zip(ids.ravel(), corners)]


def _panel_transform(found):
    """Fit and validate all 16 corners of one A4-sized printed region."""
    expected = []
    for x, y in MARKERS.values():
        right, bottom = x + MARK_SIZE - 1, y + MARK_SIZE - 1
        expected.extend([(x, y), (right, y), (right, bottom), (x, bottom)])
    source = np.concatenate([found[mid] for mid in MARKERS])
    target = np.float32(expected)
    transform, _ = cv2.findHomography(source, target)
    if transform is None:
        return None
    projected = cv2.perspectiveTransform(source[None], transform)[0]
    if np.max(np.linalg.norm(projected-target, axis=1)) > 9:
        return None
    return transform


def _rectify(image):
    gray = np.asarray(image.convert("L"))
    if min(gray.shape) < 450:
        return None
    boxes = _marker_boxes(gray)
    found = dict(boxes)
    if not MARKERS.keys() <= found.keys() or len(found) != len(boxes):
        return None
    transform = _panel_transform(found)
    if transform is None:
        return None
    result = cv2.warpPerspective(np.asarray(image), transform, (WIDTH, HEIGHT), borderValue=(255,255,255))
    return Image.fromarray(result)


def _read_marks(rectified, count):
    """Compare fill against nearby paper, excluding the printed outline."""
    gray = np.asarray(rectified.convert("L"))
    y, x = np.ogrid[-32:33, -32:33]
    inner = x*x + y*y <= 15**2
    answers = {}
    for i in range(count):
        filled, faint = [], []
        for k, letter in enumerate(CHOICES):
            x, y = _bubble(i, k)
            patch = gray[y-32:y+33, x-32:x+33]
            white = float(np.percentile(patch, 90))
            pixels = patch[inner]
            dark = np.mean(pixels < white * .63)
            if white < 90:
                faint.append(letter)
            elif dark >= .61:
                filled.append(letter)
            elif np.mean(pixels < white * .82) >= .09:
                faint.append(letter)
        if faint:
            answers[i] = ("", "填涂不清，请核对 " + "、".join(faint))
        elif filled:
            answers[i] = ("".join(filled), "")
        else:
            answers[i] = ("", "未填涂")
    return answers


def _paper_answers(text, count):
    # Match only standalone explicit response lines. Bare options, printed
    # choices following a question and answer-key paragraphs are not answers.
    result = {}
    lines = unicodedata.normalize("NFKC", text).upper().splitlines()
    for line in lines:
        line = re.sub(r"\s+", "", line)
        if re.match(r"^(?:【)?(?:参考答案|答案解析|正确答案|ANSWERKEY)", line):
            break
        match = re.fullmatch(
            r"(?:第)?(\d{1,3})(?:题|[.·、:])?(?:(?:作答|答|ANSWER):([A-D]{1,4})|\(([A-D]{1,4})\))",
            line,
        )
        if not match:
            continue
        index = int(match[1])-1
        if not 0 <= index < count:
            continue
        raw = match[2] or match[3]
        if index in result or len(set(raw)) != len(raw):
            result[index] = ("", "识别到重复作答，请核对")
        else:
            result[index] = ("".join(sorted(raw)), _CHECK_OCR)
    return result


def _recognize(image, mode, key):
    warning = ""
    records = {}
    if any(q.answer for q in key):
        if mode == "card":
            warped = _rectify(image)
            if warped is None:
                warning = "未能校正答题卡，请检查四角标记或对照原图录入。"
            else:
                image = warped
                records = _read_marks(image, len(key))
        else:
            with TemporaryDirectory() as tmp:
                photo = Path(tmp) / "page.png"
                image.save(photo)
                try:
                    records = _paper_answers(read_photo_text(photo), len(key))
                except (OSError, subprocess.SubprocessError):
                    pass
            if not records:
                warning = "未识别到明确的作答标记，请对照原图录入。"
    answers = []
    for i, q in enumerate(key):
        answer, issue = records.get(i, ("", _UNREAD))
        if not q.answer:
            answer, issue = "", "教师评分"
        elif len(q.answer) == 1 and len(answer) > 1:
            issue = "单选题检测到多个选项"
        answers.append({"answer": answer, "issue": issue,
                        "score": float(q.points) if answer and q.answer == answer else 0})
    jpeg = BytesIO()
    image.save(jpeg, format="JPEG", quality=90)
    return answers, warning, jpeg.getvalue()


def _pdf_pages(content, limit):
    # Release the PDFium lock before each recognition pass.
    with _PDF_LOCK:
        doc = pdfium.PdfDocument(content)
    try:
        with _PDF_LOCK:
            pages = len(doc)
            if pages == 0 or pages > limit:
                raise HTTPException(422, f"请上传有效 PDF，本批还可接收 {limit} 页")
        for i in range(pages):
            with _PDF_LOCK, closing(doc[i]) as page:
                side = max(page.get_size())
                if not 0 < side < 100000:
                    raise ValueError("Invalid PDF page size")
                with closing(page.render(scale=MAX_SIDE/side)) as bitmap:
                    image = bitmap.to_pil().convert("RGB").copy()
            yield image
    finally:
        with _PDF_LOCK:
            doc.close()


def _pages(content, limit):
    if content.startswith(b"%PDF-"):
        yield from _pdf_pages(content, limit)
        return
    with Image.open(BytesIO(content), formats=["JPEG", "PNG", "WEBP"]) as source:
        if source.width * source.height > 50_000_000 or getattr(source, "is_animated", False):
            raise HTTPException(422, "请使用不超过 5000 万像素的静态照片")
        source.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
        image = ImageOps.exif_transpose(source)
        if image.has_transparency_data:
            rgba = image.convert("RGBA")
            image = Image.new("RGB", rgba.size, "white")
            image.paste(rgba, mask=rgba.getchannel("A"))
        yield image.convert("RGB")


class _Choice(BaseModel):
    answer: str = Field(max_length=4, pattern=r"^[A-D]*$")

    @field_validator("answer")
    @classmethod
    def _unique(cls, answer):
        if len(set(answer)) != len(answer):
            raise ValueError("选项不能重复")
        return "".join(sorted(answer))


class _Question(_Choice):
    points: Decimal = Field(gt=0, le=100, decimal_places=2)


class _Mark(_Choice):
    score: Decimal | None = Field(ge=0, le=100, decimal_places=2)


class _Page(BaseModel):
    id: str = Field(max_length=64)
    student_id: str = Field(max_length=256)
    reviewed: StrictBool
    barcode_override: StrictBool = False
    answers: list[_Mark] = Field(min_length=1, max_length=100)


class _Review(BaseModel):
    version: int = Field(ge=1)
    pages: list[_Page] = Field(min_length=1, max_length=MAX_PAGES)
    publish: StrictBool


def _db(path):
    db = sqlite3.connect(path, timeout=10)
    db.row_factory = sqlite3.Row
    db.executescript("""
        CREATE TABLE IF NOT EXISTS scan_batches (
            id TEXT PRIMARY KEY, tenant TEXT NOT NULL, teacher TEXT NOT NULL, class_id TEXT NOT NULL,
            title TEXT NOT NULL, mode TEXT NOT NULL, created_at TEXT NOT NULL, published_at TEXT,
            total REAL NOT NULL, page_count INTEGER NOT NULL, version INTEGER NOT NULL,
            answer_key TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS scan_owner ON scan_batches(tenant,teacher,created_at);
        CREATE TABLE IF NOT EXISTS scan_pages (
            id TEXT PRIMARY KEY, batch TEXT NOT NULL, page_number INTEGER NOT NULL, filename TEXT NOT NULL,
            student_id TEXT NOT NULL, reviewed INTEGER NOT NULL, warning TEXT NOT NULL, answers TEXT NOT NULL,
            score REAL NOT NULL, image BLOB NOT NULL,
            FOREIGN KEY (batch) REFERENCES scan_batches(id));
        CREATE INDEX IF NOT EXISTS scan_batch_idx ON scan_pages(batch,page_number);
        CREATE INDEX IF NOT EXISTS scan_student_idx ON scan_pages(student_id,batch);
        CREATE TABLE IF NOT EXISTS scan_barcode_links (
            submission TEXT PRIMARY KEY REFERENCES scan_pages(id),
            status TEXT NOT NULL,
            detected_student TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS scan_paper_links (
            batch TEXT PRIMARY KEY REFERENCES scan_batches(id), paper_id TEXT NOT NULL,
            sheet_version TEXT, numbers TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS scan_continuations (
            submission TEXT REFERENCES scan_pages(id), leaf INTEGER NOT NULL, image BLOB NOT NULL,
            PRIMARY KEY(submission, leaf));
    """)
    return db


def published_scores(db_path, tenant_id, student_ids, *, breakdown_for=None):
    """Only call after authorizing the caller for the requested student IDs."""
    students = list(dict.fromkeys(s for s in student_ids if s))
    if not students:
        return []
    scores = []
    with closing(_db(db_path)) as db:
        for offset in range(0, len(students), 500):
            chunk = students[offset:offset+500]
            marks = ",".join("?" for _ in chunk)
            rows = db.execute(f"""
                SELECT p.student_id, b.class_id, b.title, p.score, b.total, b.created_at,
                       b.id AS batch_id, b.published_at,
                       CASE WHEN p.student_id=? THEN p.answers END AS responses,
                       CASE WHEN p.student_id=? THEN b.answer_key END AS rubric
                FROM scan_pages p JOIN scan_batches b ON b.id=p.batch
                WHERE b.tenant=? AND b.published_at IS NOT NULL AND p.reviewed=1
                AND p.student_id IN ({marks}) ORDER BY b.published_at DESC
            """, (breakdown_for, breakdown_for, tenant_id, *chunk))
            for row in rows:
                score = dict(row)
                responses, rubric = score.pop("responses"), score.pop("rubric")
                if responses:
                    score["items"] = [
                        {"response": answer["answer"] if key["answer"] else None,
                         "score": answer["score"], "total": key["points"]}
                        for answer, key in zip(json.loads(responses), json.loads(rubric))
                    ]
                scores.append(score)
    return scores


def _now():
    return datetime.now(timezone.utc).isoformat()


def _success(data):
    return {"code": "OK", "message": "success", "request_id": "req_" + uuid4().hex[:12], "data": data}


def _summary(batch):
    return {k: batch[k] for k in (
        "id", "title", "class_id", "mode", "created_at", "published_at", "total", "page_count", "version",
        "paper_id", "sheet_version"
    )}


def _classes(teacher_classes, actor):
    return {c["id"]: c for c in teacher_classes(actor)}


_BATCHES = """SELECT b.*, l.paper_id, l.sheet_version, l.numbers
              FROM scan_batches b LEFT JOIN scan_paper_links l ON b.id=l.batch"""


def _owned(db, actor, classes, batch_id):
    batch = db.execute(_BATCHES + " WHERE tenant=? AND teacher=? AND id=?",
                       (actor.tenant_id, actor.actor_id, batch_id)).fetchone()
    if not batch or batch["class_id"] not in classes:
        raise HTTPException(404, "未找到该批试卷")
    return batch


def _detail(db, actor, classes, batch_id):
    batch = _owned(db, actor, classes, batch_id)
    pages = db.execute("""
        SELECT p.id, filename, student_id, reviewed, warning, answers, score,
               bc.status AS barcode_status, bc.detected_student AS barcode_student_id
        FROM scan_pages p LEFT JOIN scan_barcode_links bc ON bc.submission=p.id
        WHERE batch=? ORDER BY page_number""", (batch_id,))
    return {**_summary(batch), "key": json.loads(batch["answer_key"]),
            "leaf_questions": json.loads(batch["numbers"]) if batch["numbers"] else [],
            "pages": [exam_barcodes.annotate({**dict(row), "reviewed": bool(row["reviewed"]),
                                              "answers": json.loads(row["answers"])})
                      for row in pages]}


def _save_review(db, actor, classes, batch_id, review):
    db.execute("BEGIN IMMEDIATE")
    current = _detail(db, actor, classes, batch_id)
    if current["published_at"] is not None:
        raise HTTPException(409, "该批成绩已发布，不能再次修改")
    if current["version"] != review.version:
        raise HTTPException(409, "其他窗口已更新该批试卷，请重新打开后再修改")
    pages = {page["id"]: page for page in current["pages"]}
    if len(review.pages) != len(pages) or {r.id for r in review.pages} != pages.keys():
        raise HTTPException(422, "请核对本批试卷的页数和编号")
    roster = {s["id"] for s in classes[current["class_id"]]["students"]}
    assigned = set()
    for submitted in review.pages:
        page = pages[submitted.id]
        if submitted.student_id:
            if submitted.student_id not in roster:
                raise HTTPException(422, "学生不属于所选班级")
            if submitted.student_id in assigned:
                raise HTTPException(422, "同一学生在一批试卷中只能关联一份答卷")
            if (page.get("barcode_student_id") and page["barcode_student_id"] != submitted.student_id
                    and page["student_id"] != submitted.student_id and not submitted.barcode_override):
                raise HTTPException(422, "所选学生与条形码不符，请核对原件并确认更正。")
            if review.publish:
                exam_barcodes.prevent_duplicate_release(db, actor, current, submitted.student_id,
                                                        linked=bool(page.get("barcode_status")))
            assigned.add(submitted.student_id)
        if review.publish and not (submitted.student_id and submitted.reviewed):
            raise HTTPException(422, "发布前请为每页选择学生并完成复核")
        if len(submitted.answers) != len(current["key"]):
            raise HTTPException(422, "作答数量与标准答案不一致")
        score = Decimal(0)
        answers = []
        for expected, proposed, original in zip(current["key"], submitted.answers, page["answers"]):
            points = Decimal(str(expected["points"]))
            if current["mode"] == "original" and expected["answer"] and not proposed.answer:
                # Unread text must not silently become a zero on draft save.
                # A teacher can explicitly confirm an unanswered item with 0.
                if proposed.score is None and (submitted.reviewed or review.publish):
                    raise HTTPException(422, "请先核对未识别的选项或确认未作答。")
                if proposed.score not in (None, 0):
                    raise HTTPException(422, "未作答的选择题只能记 0 分。")
                awarded = proposed.score
            elif expected["answer"]:
                awarded = points if proposed.answer == expected["answer"] else Decimal(0)
            else:
                if proposed.answer or (proposed.score is not None and proposed.score > points):
                    raise HTTPException(422, "请核对主观题分数及题型")
                if proposed.score is None and (submitted.reviewed or review.publish):
                    raise HTTPException(422, "请先为所有书写题给分。")
                awarded = proposed.score
            if awarded is not None:
                score += awarded
            answers.append({"answer": proposed.answer, "score": float(awarded) if awarded is not None else None,
                            "issue": "" if review.publish else original["issue"]})
        db.execute("""
            UPDATE scan_pages SET student_id=?, reviewed=?, warning=CASE WHEN ? THEN '' ELSE warning END,
                                  answers=?, score=?
            WHERE id=? AND batch=?""",
            (submitted.student_id, submitted.reviewed, review.publish,
             json.dumps(answers, ensure_ascii=False), float(score), submitted.id, batch_id))
    db.execute("UPDATE scan_batches SET version=version+1, published_at=? WHERE id=?",
               (_now() if review.publish else None, batch_id))
    return _detail(db, actor, classes, batch_id)


def _upload_images(files, limit):
    if not 1 <= len(files) <= limit:
        raise HTTPException(422, f"每批最多 {limit} 页")
    count = size = 0
    for file in files:
        if count >= limit:
            raise HTTPException(422, f"每批最多 {limit} 页")
        raw = file.file.read(MAX_FILE + 1)
        size += len(raw)
        if len(raw) > MAX_FILE or size > MAX_BATCH:
            raise HTTPException(413, "每个文件不超过 20 MB，每批不超过 80 MB")
        name = (file.filename or "扫描件").replace("\\", "/").split("/")[-1][:180]
        try:
            for index, image in enumerate(_pages(raw, limit-count)):
                if min(image.size) < 100:
                    raise HTTPException(422, "图片太小，请上传清晰的整页试卷")
                count += 1
                yield (f"{name} · 第 {index+1} 页" if raw.startswith(b"%PDF-") else name), image
        except (OSError, ValueError, IndexError, RuntimeError, cv2.error, Image.DecompressionBombError,
                pdfium.PdfiumError) as exc:
            raise HTTPException(422, f"无法读取 {name}，请使用清晰的 JPG、PNG、WebP 或未加密 PDF") from exc


def _paper_key(paper):
    # Keep a teacher-only snapshot of scoring guidance for this exact batch.
    return [{"question_id": q["id"], "points": q["points"], "answer": paper_layout.normalized_choice(q),
             "reference": teacher_papers.answer_notes(q)[0], "criteria": teacher_papers.rubric(q)} for q in paper["items"]]


def _submission(number, name, answers, warning, jpeg):
    score = sum(Decimal(str(a["score"] or 0)) for a in answers)
    return (uuid4().hex, number, name, warning, json.dumps(answers, ensure_ascii=False), float(score), jpeg)


def _read_uploads(files, mode, questions, *, bound=False):
    pages = []
    for name, image in _upload_images(files, MAX_PAGES):
        answers, warning, jpeg = _recognize(image, mode, questions)
        if bound:
            for item, q in zip(answers, questions):
                if not q.answer:
                    item["score"] = None
        pages.append(_submission(len(pages), name, answers, warning, jpeg))
    return pages


def _original_mark(question, observations):
    if not question.answer:
        return {"answer": "", "score": None, "issue": "教师评分"}
    # A question should have just one explicit response across the whole set.
    # Do not prefer the last page or select the response matching the key.
    if not observations:
        issue = _UNREAD
    elif len(observations) > 1:
        issue = "多页出现同一题的作答，请核对"
    else:
        mark = observations[0]
        if mark["answer"] and mark["issue"] in ("", _CHECK_OCR, _CHECK_OMR):
            return mark
        issue = mark["issue"] or _UNREAD
    return {"answer": "", "score": None, "issue": issue}


def _read_originals(files, questions, page_count, reader=None, capture=None):
    """Group unmarked original cards strictly by upload order, including PDF leaves."""
    submissions, extra = [], []
    images, observations = [], []
    limit = min(MAX_SHEET_PAGES, MAX_PAGES * page_count)
    calibrated = reader.numbers if reader else set()
    # Never let OCR on a different page, or a printed answer-key fragment,
    # override an uncertain calibrated row. Keep original indices unchanged.
    text_key = [q.model_copy(update={"answer": ""}) if i in calibrated else q
                for i, q in enumerate(questions, 1)]
    for name, image in _upload_images(files, limit):
        if capture is not None:
            capture.observe(image, first=not images)
        if not images:
            first_name = name
            observations = [[] for _ in questions]
        marks, _, jpeg = _recognize(image, "paper", text_key)
        images.append(jpeg)
        for i, (candidates, mark) in enumerate(zip(observations, marks), 1):
            if i not in calibrated and mark["issue"] != _UNREAD:
                candidates.append(mark)
        if reader:
            for n, (answer, issue) in reader.read(image, len(images)).items():
                q = questions[n-1]
                if len(q.answer) == 1 and len(answer) > 1:
                    answer, issue = "", "单选题检测到多个选项"
                observations[n-1].append({"answer": answer, "issue": issue or _CHECK_OMR,
                                          "score": float(q.points) if answer and answer == q.answer else 0})
        if len(images) < page_count:
            continue
        answers = [_original_mark(q, candidates) for q, candidates in zip(questions, observations)]
        pending = sum(bool(q.answer) and a["score"] is None for q, a in zip(questions, answers))
        warning = f"有 {pending} 道选择题未识别或作答不明确，请对照原卡核对。" if pending else ""
        submission = _submission(len(submissions), first_name, answers, warning, images[0])
        submissions.append(submission)
        extra.extend((submission[0], leaf, jpeg) for leaf, jpeg in enumerate(images[1:], 1))
        images.clear()
    if not submissions or images:
        raise HTTPException(422, f"每份原卡应有 {page_count} 页，最后一份还缺 {page_count-len(images)} 页。")
    return submissions, extra


def _read_sheets(files, actor, store, selected_id, capture=None):
    """Group consecutive sets by student. A3 sheets may arrive back side first."""
    sheet = None
    submissions, extra = [], []
    images, responses = {}, {}
    for name, image in _upload_images(files, MAX_SHEET_PAGES):
        try:
            version, index, corrected = paper_layout.identify(image)
        except duplex_scan.ScanError as exc:
            raise HTTPException(422, f"{name} {exc}") from exc
        except (ValueError, cv2.error) as exc:
            raise HTTPException(422, f"{name} 未读到卷号，请拍全二维码和四角标记。") from exc
        if not sheet:
            sheet = store.paper_sheet(actor.tenant_id, actor.actor_id, paper_id=selected_id, version=version)
            if not sheet:
                raise HTTPException(422, "卷号与所选试卷或当前教师不匹配，请核对后上传。")
            paper = store.get_teacher_paper(actor.tenant_id, actor.actor_id, sheet["paper_id"])
            key = _paper_key(paper)
            layout_pages = sheet["pages"]
        if version != sheet["version"]:
            raise HTTPException(422, "同一批内的试卷和答题卡版次必须一致，请分批上传。")
        if not 0 <= index < len(layout_pages):
            raise HTTPException(422, f"{name} 页码不属于这份答题卡。")
        page = layout_pages[index]
        try:
            duplex_scan.validate(corrected, page)
        except ValueError as exc:
            raise HTTPException(422, f"{name} {exc}") from exc
        if index in images:
            raise HTTPException(422, f"{name} 第 {index+1} 页重复，请按学生逐份上传完整答题卡。")
        if not page.get("panels") and index != len(images):
            raise HTTPException(422, f"{name} 页码不符，应为第 {len(images)+1} 页。请按学生逐份、按页码顺序上传。")
        if capture is not None:
            capture.observe(corrected, first=index == 0, start=not images, box=paper_layout.barcode_box(page))
        if index == 0:
            first_name = name
        try:
            responses.update(paper_layout.read_marks(corrected, page))
        except (ValueError, cv2.error) as exc:
            raise HTTPException(422, f"无法读取 {name} 的填涂区域，请重新拍摄。") from exc
        stream = BytesIO()
        corrected.save(stream, format="JPEG", quality=90)
        images[index] = stream.getvalue()
        if len(images) < len(layout_pages):
            continue
        if len(submissions) >= MAX_PAGES:
            raise HTTPException(422, f"每批最多 {MAX_PAGES} 名学生，请分批上传。")
        answers = []
        for n, item in enumerate(key, 1):
            expected = item["answer"]
            if expected:
                answer, issue = responses.get(n, ("", "未识别，请核对"))
                if len(expected) == 1 and len(answer) > 1:
                    issue = "单选题检测到多个选项"
                answers.append({"answer": answer, "score": item["points"] if answer == expected else 0,
                                "issue": issue})
            else:
                answers.append({"answer": "", "score": None, "issue": "教师评分"})
        submission = _submission(len(submissions), first_name, answers, "", images[0])
        submissions.append(submission)
        extra.extend((submission[0], leaf, images[leaf]) for leaf in range(1, len(images)))
        images.clear()
        responses.clear()
    if not sheet:
        raise HTTPException(422, "请上传完整的答题卡。")
    if images:
        missing = [str(i+1) for i in range(len(layout_pages)) if i not in images]
        raise HTTPException(422, f"最后一份答题卡不完整，请补齐第 {'、'.join(missing)} 页。")
    return paper, key, sheet["version"], [p["numbers"] for p in layout_pages], submissions, extra


def create_router(actor_context, get_db_path, teacher_classes, get_store=None):
    router = APIRouter(prefix="/teacher/scans")

    def teacher(actor=Depends(actor_context)):
        if actor.role != "teacher":
            raise HTTPException(403, "仅限教师使用扫描判卷")
        return actor

    @router.get("")
    def overview(actor=Depends(teacher)):
        classes = _classes(teacher_classes, actor)
        with closing(_db(get_db_path())) as db:
            batches = db.execute(_BATCHES + " WHERE tenant=? AND teacher=? ORDER BY created_at DESC",
                                 (actor.tenant_id, actor.actor_id))
            return _success({"classes": list(classes.values()),
                             "items": [_summary(row) for row in batches if row["class_id"] in classes]})

    @router.get("/template.pdf")
    def template(actor=Depends(teacher)):
        return Response(_template_pdf(), media_type="application/pdf",
                        headers={"Content-Disposition": 'attachment; filename="campus-answer-sheet.pdf"'})

    @router.post("")
    def upload(title: str = Form("", max_length=120), class_id: str = Form(...),
               mode: Literal["sheet", "card", "paper", "original"] = Form(...), key: str = Form("", max_length=20_000),
               paper_id: str = Form("", max_length=64),
               original_pages: int = Form(1, ge=1, le=MAX_SHEET_PAGES),
               requested_version: str = Form("", alias="version"), sheet_version: str = Form(""),
               files: list[UploadFile] = File(...), actor=Depends(teacher)):
        classes = _classes(teacher_classes, actor)
        if class_id not in classes:
            raise HTTPException(403, "请选择已分配的班级")
        version, numbers, extra = None, [], []
        capture = exam_barcodes.Capture(original=mode == "original") if mode in ("sheet", "original") else None
        if mode == "original" and (not paper_id or requested_version or sheet_version):
            raise HTTPException(422, "请指定导入的试卷原件，无需提供系统答题卡版本。")
        if (mode == "sheet" or paper_id) and (key or not get_store):
            raise HTTPException(422, "绑定试卷的答案和分值由系统读取，无需上传答案。")
        if mode == "sheet":
            paper, answer_key, version, numbers, pages, extra = _read_sheets(files, actor, get_store(), paper_id, capture)
            paper_id, title = paper["id"], paper["title"]
        else:
            if paper_id:
                if mode not in ("paper", "original"):
                    raise HTTPException(422, "请使用与试卷配套的答题卡。")
                paper = get_store().get_teacher_paper(actor.tenant_id, actor.actor_id, paper_id)
                if not paper:
                    raise HTTPException(404, "没有找到这份试卷。")
                if mode == "original" and not paper.get("imported"):
                    raise HTTPException(422, "原卡判卷只适用于导入的试卷。")
                title = paper["title"]
                answer_key = _paper_key(paper)
                questions = [_Question.model_validate(q) for q in answer_key]
            else:
                if not title.strip():
                    raise HTTPException(422, "请输入考试名称")
                try:
                    questions = TypeAdapter(list[_Question]).validate_json(key)
                except ValidationError as exc:
                    raise HTTPException(422, "请核对标准答案和题目分值") from exc
                if not 1 <= len(questions) <= QUESTIONS:
                    raise HTTPException(422, "每页可设置 1 至 40 道题")
                answer_key = [{"answer": q.answer, "points": float(q.points)} for q in questions]
            if mode == "original":
                reader = None
                if zones := paper.get("original_zones"):
                    if original_pages != paper.get("card_pages"):
                        raise HTTPException(422, "每份页数必须与标定时的原卡页数一致。")
                    source = get_store().paper_file(actor.tenant_id, actor.actor_id, paper_id, "card")
                    if not source:
                        raise HTTPException(422, "找不到标定时的空白原卡。")
                    try:
                        reader = original_omr.Reader(source, zones, original_pages)
                    except ValueError as exc:
                        raise HTTPException(422, str(exc)) from exc
                pages, extra = _read_originals(files, questions, original_pages, reader, capture)
                numbers = [list(range(1, len(questions)+1)) for _ in range(original_pages)]
            else:
                pages = _read_uploads(files, mode, questions, bound=bool(paper_id))
        classes = _classes(teacher_classes, actor)
        if class_id not in classes:
            raise HTTPException(403, "班级分配已变更，请刷新后重试")
        if len(pages) > len(classes[class_id]["students"]):
            raise HTTPException(422, "每份对应一名学生，上传份数不能超过该班学生人数")
        batch_id = uuid4().hex
        with closing(_db(get_db_path())) as db, db:
            bindings = capture.bindings(db, actor, classes[class_id], paper_id, pages) if capture else {}
            db.execute("""
                INSERT INTO scan_batches(id,tenant,teacher,class_id,title,mode,created_at,
                                         total,page_count,version,answer_key)
                VALUES (?,?,?,?,?,?,?,?,?,1,?)""",
                (batch_id, actor.tenant_id, actor.actor_id, class_id, title.strip(), mode, _now(),
                 float(sum(Decimal(str(q["points"])) for q in answer_key)), len(pages), json.dumps(answer_key)))
            if paper_id:
                db.execute("INSERT INTO scan_paper_links(batch,paper_id,sheet_version,numbers) VALUES(?,?,?,?)",
                           (batch_id, paper_id, version, json.dumps(numbers)))
            db.executemany("""
                INSERT INTO scan_pages(batch,id,page_number,filename,warning,answers,score,image,student_id,reviewed)
                VALUES (?,?,?,?,?,?,?,?,?,0)""",
                [(batch_id, *row, bindings.get(row[0], ("", ""))[1]) for row in pages])
            db.executemany("INSERT INTO scan_barcode_links(submission,status,detected_student) VALUES(?,?,?)",
                           [(pid, status, sid) for pid, (status, sid) in bindings.items()])
            db.executemany("INSERT INTO scan_continuations(submission,leaf,image) VALUES(?,?,?)", extra)
            return _success(_detail(db, actor, classes, batch_id))

    @router.get("/{batch_id}")
    def detail(batch_id: str, actor=Depends(teacher)):
        with closing(_db(get_db_path())) as db:
            db.execute("BEGIN")
            return _success(_detail(db, actor, _classes(teacher_classes, actor), batch_id))

    @router.get("/{batch_id}/pages/{page_id}")
    def page_image(batch_id: str, page_id: str, leaf: int = 0, actor=Depends(teacher)):
        with closing(_db(get_db_path())) as db:
            _owned(db, actor, _classes(teacher_classes, actor), batch_id)
            if leaf:
                image = db.execute("""SELECT c.image FROM scan_continuations c JOIN scan_pages p ON p.id=c.submission
                                      WHERE p.batch=? AND p.id=? AND c.leaf=?""", (batch_id, page_id, leaf)).fetchone()
            else:
                image = db.execute("SELECT image FROM scan_pages WHERE batch=? AND id=?", (batch_id, page_id)).fetchone()
            if not image:
                raise HTTPException(404, "未找到试卷页面")
            return Response(image[0], media_type="image/jpeg", headers={"Cache-Control": "private, no-store"})

    @router.put("/{batch_id}")
    def review(batch_id: str, payload: _Review, actor=Depends(teacher)):
        with closing(_db(get_db_path())) as db, db:
            return _success(_save_review(db, actor, _classes(teacher_classes, actor), batch_id, payload))

    return router
