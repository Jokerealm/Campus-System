"""Recognize an A3 face as two adjacent, independently rectified A4 panels."""
from __future__ import annotations

import re

import cv2
import numpy as np
import zxingcpp
from PIL import Image


class ScanError(ValueError):
    """A sheet was found but its panels cannot safely be combined."""


def _transforms(boxes):
    from app.scan_grading import MARKERS, MARK_SIZE, WIDTH, _panel_transform

    left, right = {}, {}
    for marker in MARKERS:
        pair = [box for mid, box in boxes if mid == marker]
        if len(pair) != 2:
            return None
        # ArUco corners are ordered relative to the printed symbol. The
        # average horizontal edge still points towards the right panel when
        # the phone is upside down, or the sheet is off-centre in the frame.
        axis = sum(box[1]-box[0]+box[2]-box[3] for box in pair)
        left[marker], right[marker] = sorted(pair, key=lambda box: box.mean(axis=0) @ axis)
    first, second = _panel_transform(left), _panel_transform(right)
    if first is None or second is None:
        return None
    # Test the seam at both ends, not a single homography over the fold.
    # Allow a small bend but not two unrelated sheets in a single photo.
    for marker in (11, 37):
        projected = cv2.perspectiveTransform(right[marker][None], first)[0].mean(axis=0)
        target = np.asarray(MARKERS[marker]) + (MARK_SIZE-1)/2 + (WIDTH, 0)
        if np.linalg.norm(projected-target) > MARK_SIZE:
            return None
    return first, second


def _read_code(panel):
    from app import paper_layout
    from app.paper_layout import QR_X, QR_Y, QR_SIDE, QR_PADDING

    try:
        return paper_layout._decode_qr(panel)[:2]
    except ValueError:
        pass
    # The same phone resolution covers twice as much paper on A3. For small
    # QR modules, try a second decoder on the designated area only. A printed
    # module spans six rectified pixels, so sharpen below half that width.
    # Never interpolate a missing version or page.
    region = panel.crop((QR_X-QR_PADDING, QR_Y-QR_PADDING,
                         QR_X+QR_SIDE+QR_PADDING, QR_Y+QR_SIDE+QR_PADDING))
    gray = np.asarray(region.convert("L"))
    blurred = cv2.GaussianBlur(gray, (0, 0), 2.4)
    for amount in (0, 1.2, 3):
        pixels = cv2.addWeighted(gray, 1+amount, blurred, -amount, 0) if amount else gray
        symbols = zxingcpp.read_barcodes(pixels, formats=zxingcpp.BarcodeFormat.QRCode)
        if len(symbols) == 1 and symbols[0].valid:
            match = re.fullmatch(r"CS1:([a-fA-F0-9]{16}):([1-9]\d{0,3})", symbols[0].text)
            if match:
                return match[1], int(match[2])-1
    return None


def identify(image: Image.Image) -> tuple[str, int, Image.Image] | None:
    """Return None for a single A4, irrespective of the camera orientation."""
    from app.scan_grading import HEIGHT, WIDTH, _marker_boxes

    if min(image.size) < 450:
        return None
    gray = np.asarray(image.convert("L"))
    boxes = _marker_boxes(gray)
    if len(boxes) <= 4:
        return None
    transforms = _transforms(boxes)
    if transforms is None:
        transforms = _transforms(_marker_boxes(cv2.GaussianBlur(gray, (5, 5), .8)))
    if transforms is None:
        return None

    rgb = np.asarray(image if image.mode == "RGB" else image.convert("RGB"))
    aligned = Image.new("RGB", (2*WIDTH, HEIGHT), "white")
    codes = []
    for column, transform in enumerate(transforms):
        pixels = cv2.warpPerspective(rgb, transform, (WIDTH, HEIGHT), borderValue=(255, 255, 255))
        panel = Image.fromarray(pixels)
        aligned.paste(panel, (column*WIDTH, 0))
        code = _read_code(panel)
        if not code:
            if column == 0:
                raise ScanError("未读到 A3 左栏二维码，请拍清整面答题卡。")
            # The last face may have a deliberately blank right panel.
            # The stored edition must confirm that before any mark is read.
            break
        codes.append(code)
    if len(codes) == 2 and codes[0] != codes[1]:
        raise ScanError("A3 左右栏的版次或页码不一致，请核对整面答题卡。")
    aligned.info["campus_panel_count"] = len(codes)
    version, index = codes[0]
    return version, index, aligned


def validate(aligned: Image.Image, page: dict) -> None:
    """Cross-check geometry against the frozen edition, even for a blank half."""
    from app.scan_grading import HEIGHT, WIDTH

    if not page.get("panels"):
        if aligned.size != (WIDTH, HEIGHT):
            raise ScanError("本版为 A4 答题卡，请每张图片只上传一页。")
        return
    if aligned.size != (2*WIDTH, HEIGHT):
        raise ScanError("请上传完整的 A3 横向答题卡，保留左右两栏及全部定位标记。")
    if aligned.info.get("campus_panel_count") != len(page["panels"]):
        raise ScanError("A3 右栏二维码与排版不符，请拍清整面答题卡。")
