"""A4 cut-apart Code 128 labels. Matching, authorization and assignment live upstream."""
from __future__ import annotations

from io import BytesIO
import re

import cv2
import numpy as np
from PIL import Image, ImageDraw
from reportlab.graphics.barcode.code128 import Code128
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas
import zxingcpp

from app.paper_layout import _font

COLUMNS, ROWS = 3, 10
PER_PAGE = COLUMNS * ROWS
LEFT, TOP = 7.5, 29
WIDTH, HEIGHT = 65, 25
# Use 406 dpi for the Chinese text only. Bars, cut lines and numbers are vectors.
_SCALE = 16


class _VectorCode128(Code128):
    """Fill all bars as a single path so rasterizers preserve narrow white gaps."""

    def draw(self):
        # PDFium can snap each separately painted rectangle out to pixel edges.
        # After resizing a sticker that can shrink a three-pixel space to one.
        self._bars = self.canv.beginPath()
        super().draw()
        self.canv.drawPath(self._bars, stroke=0, fill=1)

    def rect(self, x, y, width, height):
        self._bars.rect(x, y, width, height)


def _origin(index):
    return LEFT + index % COLUMNS * WIDTH, TOP + index // COLUMNS * HEIGHT


def label_box(size: tuple[int, int], index: int = 0) -> tuple[int, int, int, int]:
    """Pillow crop coordinates on a rendered, uncropped A4 page. Index is page-local."""
    if not 0 <= index < PER_PAGE:
        raise ValueError("标签位置超出本页。")
    x, y = _origin(index)
    sx, sy = size[0]/210, size[1]/297
    return round(x*sx), round(y*sy), round((x+WIDTH)*sx), round((y+HEIGHT)*sy)


def _clean(text):
    return " ".join(str(text or "").split())[:180]


def _write(image, text, x, y, width, pt, *, bold=False, right=False, keep_end=False):
    """Fit one line, preserving the distinguishing suffix of long student numbers."""
    text = _clean(text)
    limit = width*_SCALE
    if not text or limit <= 0:
        return
    size = round(pt*_SCALE/mm)
    minimum = round(min(pt, 6.5)*_SCALE/mm)
    while True:
        face = _font(size, bold)
        if face.getlength(text) <= limit or size == minimum:
            break
        size = max(minimum, size-3)
    if face.getlength(text) > limit:
        low, high = 0, len(text)
        while high-low > 1:
            count = (low+high)//2
            trial = "…"+text[-count:] if keep_end else text[:count]+"…"
            if face.getlength(trial) <= limit:
                low = count
            else:
                high = count
        text = ("…"+text[-low:] if keep_end else text[:low]+"…") if low else "…"
    l, t, r, b = face.getbbox(text)
    px = x*_SCALE-(r if right else l)
    ImageDraw.Draw(image).text((round(px), round(y*_SCALE-(t+b)/2)), text, font=face, fill=0)


def _draw(doc, image, x, y):
    w, h = image.width/_SCALE, image.height/_SCALE
    doc.drawImage(ImageReader(image), x*mm, A4[1]-(y+h)*mm, width=w*mm, height=h*mm)


def _header(doc, title, room, count, page, pages):
    head = Image.new("L", (195*_SCALE, 19*_SCALE), 255)
    _write(head, title or "考试条码标签", 0, 4, 148, 15, bold=True)
    _write(head, f"第 {page} / {pages} 页    {count} 枚", 195, 4, 43, 10, right=True)
    _write(head, room, 0, 11, 51, 10, bold=True)
    _write(head, "按 100% 实际大小打印，沿虚线裁切。核对姓名和学号后，横贴在答题卡首页贴码框内。",
           195, 11, 142, 9, right=True)
    _draw(doc, head, LEFT, 6.5)
    doc.setStrokeGray(0)
    doc.setLineWidth(.8)
    doc.line(LEFT*mm, A4[1]-22.5*mm, (210-LEFT)*mm, A4[1]-22.5*mm)


def _label(doc, x, y, label, room, title):
    band = Image.new("L", (WIDTH*_SCALE, 8*_SCALE), 255)
    name = _clean(label["name"])
    # Favor a long name when the class name fits in a compact right column.
    room_width = max(18, min(30, _font(45).getlength(room)/_SCALE+1))
    _write(band, name, 2.4, 2.8, 58-room_width, 10.5, bold=True)
    _write(band, room, 62.6, 2.8, room_width, 8.4, right=True)
    student = _clean(label["student_id"])
    id_width = min(60, max(16, _font(43).getlength(student)/_SCALE+1))
    _write(band, student, 2.4, 6.45, id_width, 7.4, keep_end=True)
    if id_width < 47:
        _write(band, title, 62.6, 6.45, 58-id_width, 7.4, right=True)
    _draw(doc, band, x, y)
    code = str(label["code"])
    # 18 digits in Code Set C occupy 134 modules. Each side has > 13 quiet modules.
    barcode = _VectorCode128(code, barWidth=.405*mm, barHeight=11*mm, quiet=False, humanReadable=False)
    barcode.drawOn(doc, (x+WIDTH/2)*mm-barcode.width/2, A4[1]-(y+19.9)*mm)
    doc.setFillGray(0)
    doc.setFont("Courier-Bold", 9.5)
    doc.drawCentredString((x+WIDTH/2)*mm, A4[1]-(y+23.6)*mm, code)


def pdf(paper: dict, room: dict, labels: list[dict]) -> bytes:
    """Render all labels, or a single reprint, in the supplied roster order."""
    if not labels:
        raise ValueError("请选择需要打印条码的学生。")
    for label in labels:
        if not re.fullmatch(r"71[0-9]{16}", str(label.get("code", ""))):
            raise ValueError("条码必须是以 71 开头的 18 位数字。")
    title = _clean(paper.get("title"))
    room_name = _clean(room.get("name") or room.get("id"))
    data = BytesIO()
    doc = canvas.Canvas(data, pagesize=A4, pageCompression=1)
    doc.setTitle(title+" · 考生条码")
    total = (len(labels)+PER_PAGE-1)//PER_PAGE
    for start in range(0, len(labels), PER_PAGE):
        group = labels[start:start+PER_PAGE]
        _header(doc, title, room_name, len(group), start//PER_PAGE+1, total)
        for i, label in enumerate(group):
            _label(doc, *_origin(i), label, room_name, title)
        # One shared cut per edge, with no gutters or empty label frames.
        doc.setStrokeGray(.46)
        doc.setLineWidth(.45)
        doc.setDash(1.9, 1.9)
        for i in range(len(group)):
            x, y = _origin(i)
            left, right = x*mm, (x+WIDTH)*mm
            top, bottom = A4[1]-y*mm, A4[1]-(y+HEIGHT)*mm
            if i < COLUMNS:
                doc.line(left, top, right, top)
            if i % COLUMNS == 0:
                doc.line(left, top, left, bottom)
            doc.line(right, top, right, bottom)
            doc.line(left, bottom, right, bottom)
        doc.showPage()
    doc.save()
    return data.getvalue()


def _decode(image):
    # Deliberately return foreign Code 128 values. The caller rejects unknown
    # or conflicting assignments instead of silently falling back to a name.
    symbols = zxingcpp.read_barcodes(image, formats=zxingcpp.BarcodeFormat.Code128,
                                     text_mode=zxingcpp.TextMode.Plain)
    return {s.text for s in symbols if s.valid}


def _restore_bars(gray):
    """Undo camera blur on a rectified sticker, without guessing any digits."""
    # Average along the vertical bars, then apply a regularized inverse Gaussian
    # filter across them. The narrowest bars are ~3 pixels at the sheet's 200 dpi.
    patch = cv2.blur(np.asarray(gray), (1, 13))
    freq = np.fft.rfftfreq(patch.shape[1])
    blur = np.exp(-2 * np.pi**2 * (2.2 * freq)**2)
    signal = np.fft.rfft(patch.astype(np.float32), axis=1) * blur / (blur**2 + .003)
    restored = np.fft.irfft(signal, n=patch.shape[1], axis=1)
    contrast = np.clip((restored-105)*1.4+128, 0, 255).astype(np.uint8)
    return cv2.resize(contrast, None, fx=2, fy=1, interpolation=cv2.INTER_CUBIC)


def read(image: Image.Image, box: tuple | None = None, *, quick: bool = False) -> set[str]:
    """Read within an absolute (left, top, right, bottom) box, or the entire page."""
    if box is not None:
        left, top, right, bottom = map(round, box)
        bounds = max(0, left), max(0, top), min(image.width, right), min(image.height, bottom)
        if bounds[0] >= bounds[2] or bounds[1] >= bounds[3]:
            return set()
        image = image.crop(bounds)
    gray = image.convert("L")
    if min(gray.size) < 8:
        return set()
    if quick:
        return _decode(gray)
    dark, light = gray.getextrema()
    if dark == light:
        return set()
    # A full A4 scan is about 4x wider than the corresponding label. Bring
    # narrow bars back to several samples per module before local binarization.
    side = max(gray.size)
    effective = side/4.5 if min(gray.size) > side*.58 and side > 620 else side
    scale = 3 if effective < 300 else 2 if effective < 445 else 1.3 if effective < 610 else 1
    original = gray
    if scale > 1:
        gray = gray.resize((round(gray.width*scale), round(gray.height*scale)), Image.Resampling.BICUBIC)
    found = _decode(gray)
    if found:
        return found
    if scale > 1 and (found := _decode(original)):
        return found
    # Earlier PDFs can still exhibit per-bar pixel rounding. Sample at an
    # independent horizontal pitch before attempting any image restoration.
    if side <= 1100:
        size = (original.width*2, original.height) if original.width >= original.height else (
            original.width, original.height*2)
        found = _decode(original.resize(size, Image.Resampling.BICUBIC))
        if found:
            return found
    if original.width > original.height and side <= 1100:
        found = _decode(_restore_bars(original))
        if found:
            return found
    # A short, wide code can tilt far enough that no single row crosses all
    # bars. Retry modest rotations without ever sampling outside the box.
    for angle in (15, -15):
        found.update(_decode(gray.rotate(angle, Image.Resampling.BILINEAR, expand=True, fillcolor=255)))
    return found
