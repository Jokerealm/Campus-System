"""Read teacher-calibrated A-D rows against the actual, unfilled original."""
from __future__ import annotations

from contextlib import closing
from io import BytesIO

import cv2
from fastapi import HTTPException
import numpy as np
from PIL import Image
import pypdfium2 as pdfium


def _originals(data):
    # Identical PDF rasterization, EXIF orientation and image limits for the
    # calibration preview and the reference used when grading.
    from app.scan_grading import MAX_SHEET_PAGES, _pages

    try:
        with closing(_pages(data, MAX_SHEET_PAGES)) as pages:
            yield from pages
    except (OSError, ValueError, IndexError, RuntimeError, HTTPException, Image.DecompressionBombError,
            pdfium.PdfiumError, cv2.error) as exc:
        raise ValueError("请使用可读取的 PDF、JPG、PNG 或 WebP 原卡。") from exc


def preview(data: bytes, page: int) -> bytes:
    """Render the requested one-based page, without any answer overlays."""
    if page < 1:
        raise ValueError("原卡没有这一页。")
    with closing(_originals(data)) as pages:
        for index, image in enumerate(pages, 1):
            if index == page:
                stream = BytesIO()
                image.save(stream, "PNG")
                return stream.getvalue()
    raise ValueError("原卡没有这一页。")


def _normalize(gray):
    # Estimate the local paper brightness to compensate for uneven lighting.
    h, w = gray.shape
    small = cv2.resize(gray, (max(1, w//12), max(1, h//12)), interpolation=cv2.INTER_AREA)
    white = cv2.dilate(small, np.ones((7, 7), np.uint8))
    background = cv2.resize(white, (w, h), interpolation=cv2.INTER_LINEAR)
    return cv2.divide(gray, np.maximum(background, 100), scale=255)


def _matches(original, scan):
    """Require the preprinted ink to coincide in every populated part of the page."""
    printed = original < 150
    count = np.count_nonzero(printed)
    if count < 50 or count > printed.size*.35:
        return False
    if np.count_nonzero((original > 205) & (scan < 155)) > .3*printed.size:
        return False
    near = cv2.erode(scan, np.ones((5, 5), np.uint8)) < 180
    missed = printed & ~near
    if np.count_nonzero(missed) > count*.06:
        return False
    # A one-row shift on a repetitive grid may appear to be a global match.
    h, w = original.shape
    for row in range(5):
        for col in range(5):
            tile = np.s_[h*row//5:h*(row+1)//5, w*col//5:w*(col+1)//5]
            total = np.count_nonzero(printed[tile])
            if total >= 40 and np.count_nonzero(missed[tile]) > .16*total:
                return False
    return True


def _align(original, photo):
    """Accept clean rescans or a small, well-supported projective correction."""
    h, w = original.shape
    scan = _normalize(cv2.resize(photo, (w, h), interpolation=cv2.INTER_LINEAR))
    if _matches(original, scan):
        return scan
    scale = min(1., 1550 / max(w, h))
    detector = cv2.SIFT_create(nfeatures=1800)
    features = [detector.detectAndCompute(cv2.resize(im, None, fx=scale, fy=scale), None)
                for im in (original, scan)]
    (a, da), (b, db) = features
    if min(len(a), len(b)) < 12:
        return None
    pairs = cv2.BFMatcher().knnMatch(da, db, k=2)
    good = [p for p, q in pairs if p.distance < .72*q.distance]
    if len(good) < 12:
        return None
    src = np.float32([a[m.queryIdx].pt for m in good])/scale
    dst = np.float32([b[m.trainIdx].pt for m in good])/scale
    matrix, keep = cv2.findHomography(src, dst, cv2.RANSAC, 3/scale)
    if matrix is None or keep.sum() < max(10, .55*len(good)):
        return None
    anchors = src[keep.ravel() > 0]
    if cv2.contourArea(cv2.convexHull(anchors)) < .025*w*h:
        return None
    corners = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    projected = cv2.perspectiveTransform(corners[None], matrix)[0]
    if not np.isfinite(projected).all() or np.max(np.abs((projected-corners)/[w, h])) > .18:
        return None
    # Large rotations, skew and severe foreshortening require manual review.
    edges = np.roll(projected, -1, axis=0) - projected
    if (np.any(abs(edges[::2, 1]) > .12*w) or np.any(abs(edges[1::2, 0]) > .12*h)
            or abs(edges[0, 0]+edges[2, 0]) > .12*w or abs(edges[1, 1]+edges[3, 1]) > .12*h):
        return None
    corrected = cv2.warpPerspective(scan, matrix, (w, h),
                                    flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderValue=255)
    return corrected if _matches(original, corrected) else None


def _mark(original, scan, x, y, pitch):
    """Return True for new dark ink, False for clean paper, None if ambiguous."""
    h, w = original.shape
    radius = max(3, round(min(.19*pitch, .007*max(w, h))))
    reach = min(round(.43*pitch), 3*radius)
    if not reach <= x < w-reach or not reach <= y < h-reach:
        return None
    area = np.s_[y-reach:y+reach+1, x-reach:x+reach+1]
    before, after = original[area], scan[area]
    printed = before < 165
    if printed.sum() < 6:
        return None
    if (printed & (cv2.erode(after, np.ones((5, 5), np.uint8)) > 180)).sum() > .18*printed.sum():
        return None
    # Exclude printed option letters, outlines and anti-aliased edges.
    blank = before > 200
    yy, xx = np.ogrid[-reach:reach+1, -reach:reach+1]
    distance = xx*xx + yy*yy
    center = blank & (distance <= radius*radius)
    outer = blank & (distance >= (.82*reach)**2)
    if (outer & (after < 140)).sum() > max(8, .38*outer.sum()):
        return None  # broad shadow, stroke through the option or a clipped page
    free = center.sum()
    if free < .32*np.pi*radius**2:
        return None
    dark = (center & (after < 115)).sum()/free
    if dark >= .62:
        return True
    clean = cv2.erode(before, np.ones((3, 3), np.uint8)) > 180
    if (center & (after < 188)).sum()/free > .12 or (clean & (after < 155)).sum() > .28*np.pi*radius**2:
        return None
    return False


def _rows(original, scan, zone):
    h, w = original.shape
    count = zone["last"] - zone["first"]
    step_x = w*(zone["dx"]-zone["ax"])/3
    step_y = h*(zone["dy"]-zone["ay"])/count if count else 0
    start = h*(zone["ay"] if count else (zone["ay"]+zone["dy"])/2)
    pitch = min(step_x, step_y) if count else step_x
    for i in range(count+1):
        number = zone["first"]+i
        if scan is None or pitch < 12:
            yield number, ("", "原卡未能可靠对齐，请对照原图确认")
            continue
        y = round(start + step_y*i)
        states = [_mark(original, scan, round(w*zone["ax"]+step_x*j), y, pitch) for j in range(4)]
        if None in states:
            yield number, ("", "填涂不清或位置不符，请核对")
        else:
            answer = "".join(letter for letter, filled in zip("ABCD", states) if filled)
            yield number, (answer, "" if answer else "未填涂，请核对")


class Reader:
    """Per-upload references. Keep only compressed pages that have calibrated rows."""

    def __init__(self, data, zones, page_count):
        self.zones = {}
        self.numbers = set()
        self.images = {}
        for zone in zones:
            self.zones.setdefault(zone["page"], []).append(zone)
            self.numbers.update(range(zone["first"], zone["last"]+1))
        count = 0
        for count, image in enumerate(_originals(data), 1):
            if count in self.zones:
                self.images[count] = cv2.imencode(".png", np.asarray(image.convert("L")))[1]
        if count != page_count or self.images.keys() != self.zones.keys():
            raise ValueError("每份页数与原卡不一致，请核对标定页码。")

    def read(self, image, page):
        if page not in self.images:
            return {}
        original = _normalize(cv2.imdecode(self.images[page], cv2.IMREAD_GRAYSCALE))
        try:
            scan = _align(original, np.asarray(image.convert("L")))
        except cv2.error:
            scan = None
        result = {}
        for zone in self.zones[page]:
            for number, candidate in _rows(original, scan, zone):
                result[number] = ("", "重复标定，请核对") if number in result else candidate
        return result
