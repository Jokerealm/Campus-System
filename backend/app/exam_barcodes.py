"""Teacher-issued candidate labels. Recognition suggests a binding, never a release of grades."""
from collections import Counter

from fastapi import HTTPException

from app import exam_labels, paper_sheets

_WARNINGS = {
    "missing": "首页未读到条形码，请核对姓名和学号后选择学生。",
    "unknown": "条形码与本卷、当前班级或在班名单不符，请核对原件。",
    "conflict": "同一份答卷的条形码冲突，请核对各页和学生。",
    "duplicate": "本批有多份答卷使用相同条形码，请核对学生。",
}


def download(store, actor, paper, classes, class_id, student_id):
    room = next((c for c in classes if c["id"] == class_id), None)
    if room is None:
        raise HTTPException(403, detail={"message": "请在任教班级中选择打印名单。"})
    students = [s for s in room["students"] if student_id is None or student_id == s["id"]]
    if not students:
        message = "学生不属于当前班级。" if student_id is not None else "班级中暂无可打印的学生。"
        raise HTTPException(422, detail={"message": message})
    codes = store.paper_barcodes(actor.tenant_id, actor.actor_id, paper["id"], class_id,
                                 issue_for=tuple(s["id"] for s in students))
    if not codes:
        raise HTTPException(404, detail={"message": "没有找到试卷。"})
    labels = [{"student_id": s["id"], "name": s.get("name") or s["id"], "code": codes[s["id"]]} for s in students]
    return paper_sheets._file(paper, "考生条形码.pdf", exam_labels.pdf(paper, room, labels), "application/pdf")


class Capture:
    """Keep observations in upload order. Only the first page can identify a candidate."""

    def __init__(self, *, original=False):
        self.original = original
        self.required = False
        self.first_pages = []
        self.all_codes = []

    def observe(self, image, *, first, box=None, start=None):
        if box:
            self.required = True
        try:
            codes = exam_labels.read(image, quick=not (self.original and first))
            if box:
                # Try the known label crop as well for small or tilted stickers.
                codes.update(exam_labels.read(image, box))
        except (ValueError, RuntimeError, OSError):
            # A decoder failure cannot be treated as positive evidence.
            codes = set()
        # Duplex scanners may output the back before the front. Only the
        # printed first side identifies a student, but check every side for
        # conflicting codes, including ones received before the front.
        if start is None:
            start = first
        if start:
            self.first_pages.append(set())
            self.all_codes.append(set())
        if first:
            self.first_pages[-1].update(codes)
        self.all_codes[-1].update(codes)

    def bindings(self, db, actor, room, paper_id, pages):
        """Resolve only within the current roster, paper and owner's school."""
        issued = db.execute(
            """SELECT b.code,b.student_id FROM paper_student_barcodes b
               JOIN teacher_papers p ON b.paper_id=p.paper_id
               WHERE p.tenant_id=? AND p.teacher_id=? AND p.paper_id=? AND b.class_id=?""",
            (actor.tenant_id, actor.actor_id, paper_id, room["id"]),
        )
        roster = {s["id"] for s in room["students"]}
        by_code = {code: sid for code, sid in issued if sid in roster}
        if not self.required and not (self.original and by_code) and not any(self.all_codes):
            return {}
        occurrences = Counter(code for codes in self.all_codes for code in codes)
        result = {}
        for page, first, codes in zip(pages, self.first_pages, self.all_codes, strict=True):
            if len(codes) > 1:
                status = "conflict"
            elif not first:
                status = "missing"
            else:
                code = next(iter(first))
                if code not in by_code:
                    status = "unknown"
                elif occurrences[code] > 1:
                    status = "duplicate"
                else:
                    result[page[0]] = ("matched", by_code[code])
                    continue
            result[page[0]] = (status, "")
        return result


def annotate(page):
    """Retain the original observation even if a teacher corrects it by hand."""
    status = page.get("barcode_status")
    if not status:
        page.pop("barcode_status", None)
        page.pop("barcode_student_id", None)
    elif page["student_id"] != page["barcode_student_id"]:
        page["barcode_status"] = "manual"
    elif status in _WARNINGS and not page["student_id"]:
        page["warning"] = " ".join(filter(None, (_WARNINGS[status], page["warning"])))
    return page


def prevent_duplicate_release(db, actor, batch, student_id, *, linked):
    """One grade per student and paper when either attempt uses candidate labels."""
    if not batch["paper_id"]:
        return
    existing = db.execute(
        """SELECT 1 FROM scan_batches b
           JOIN scan_paper_links l ON l.batch=b.id
           JOIN scan_pages p ON p.batch=b.id
           LEFT JOIN scan_barcode_links bc ON bc.submission=p.id
           WHERE b.tenant=? AND b.teacher=? AND l.paper_id=? AND p.student_id=?
             AND b.published_at IS NOT NULL AND (? OR bc.submission IS NOT NULL) LIMIT 1""",
        (actor.tenant_id, actor.actor_id, batch["paper_id"], student_id, int(linked)),
    ).fetchone()
    if existing:
        raise HTTPException(409, "该学生已有本卷发布成绩，请核对是否重复扫描。")
