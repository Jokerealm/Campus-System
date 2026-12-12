"""Initial conditions for the five physics constructions on student papers."""
from math import sqrt

from PIL import Image, ImageDraw, ImageOps


def _label(canvas, point, text):
    # The answer-sheet layout also calls this module to draw the diagram.
    from app.paper_layout import _font

    canvas.text(point, text, font=_font(50), anchor="mm", fill="#182b3b")


def _dot(canvas, x, y, radius=10):
    canvas.ellipse((x - radius, y - radius, x + radius, y + radius), fill="#182b3b")


def _arrow(canvas, start, end, at=1.0):
    x, y = start
    dx, dy = end[0] - x, end[1] - y
    length = (dx * dx + dy * dy) ** .5
    ux, uy = dx / length, dy / length
    tip = x + at * dx, y + at * dy
    bx, by = tip[0] - 42 * ux, tip[1] - 42 * uy
    canvas.line((start, end), fill="#182b3b", width=6)
    canvas.polygon((tip, (bx + 15 * uy, by - 15 * ux), (bx - 15 * uy, by + 15 * ux)), fill="#182b3b")


def _mirror(canvas, y, *, incidence=False):
    for x in range(84, 1145, 34):
        if incidence and 560 < x < 675:
            continue
        canvas.line((x, y, x - 23, y + 27), fill="#64798b", width=4)
    canvas.line((60, y, 1140, y), fill="#182b3b", width=7)


def _incident_ray(canvas):
    # 30 degrees to the mirror surface. The normal is part of the answer.
    y = 576
    _mirror(canvas, y, incidence=True)
    _arrow(canvas, (90, y - 510 / sqrt(3)), (600, y), at=.68)
    canvas.arc((430, y - 170, 770, y + 170), 180, 210, fill="#425466", width=5)
    _label(canvas, (352, y - 66), "30°")
    _dot(canvas, 600, y)
    _label(canvas, (646, y + 52), "O")


def _incline(canvas):
    # Leave a gap above the board for a student's tangential force vector.
    canvas.line(((105, 626), (1095, 194), (1109, 226), (119, 658), (105, 626)),
                fill="#425466", width=5, joint="curve")
    _dot(canvas, 593, 394, 14)


def _water_surface(canvas):
    canvas.line((60, 400, 1140, 400), fill="#425466", width=5)
    _label(canvas, (137, 338), "空气")
    _label(canvas, (137, 462), "水")
    _arrow(canvas, (230, 78), (600, 400), at=.63)
    _dot(canvas, 600, 400)
    _label(canvas, (545, 449), "O")


def _convex_lens(canvas):
    # A is 2.5 focal lengths to the left. Nothing is drawn on the image side
    # except the principal axis and the given focus.
    canvas.line((48, 400, 1152, 400), fill="#425466", width=4)
    for end in (78, 722):
        _arrow(canvas, (600, 400), (600, end))
    _label(canvas, (562, 448), "O")
    for x, y in ((416, 448), (784, 352)):
        _dot(canvas, x, 400, 8)
        _label(canvas, (x, y), "F")
    _arrow(canvas, (140, 400), (140, 178))
    _label(canvas, (140, 448), "A")
    _label(canvas, (140, 132), "B")


def _point_source(canvas):
    _mirror(canvas, 400)
    _dot(canvas, 600, 108)
    _label(canvas, (650, 104), "S")
    # The sheet can be resized. Indicate the given distance away from the
    # source, keeping the perpendicular and the whole lower half clear.
    canvas.line((245, 108, 505, 108), fill="#64798b", width=3)
    canvas.line((270, 108, 270, 400), fill="#425466", width=4)
    for y, dy in ((108, 24), (400, -24)):
        canvas.polygon(((270, y), (261, y + dy), (279, y + dy)), fill="#425466")
    _label(canvas, (170, 254), "3 cm")


_FIGURES = {
    "junior-physics-05": _incident_ray,
    "junior-physics-demo-03": _incline,
    "junior-physics-demo-13": _water_surface,
    "junior-physics-demo-24": _convex_lens,
    "junior-physics-stem-02": _point_source,
}


def available(q) -> bool:
    return q.get("id") in _FIGURES


def draw(q, width: int, height: int) -> Image.Image:
    """Fit the fixed-proportion construction inside the writable rectangle."""
    diagram = Image.new("RGB", (1200, 800), "white")
    _FIGURES[q["id"]](ImageDraw.Draw(diagram))
    diagram = ImageOps.contain(diagram, (width, height), Image.Resampling.LANCZOS)
    result = Image.new("RGB", (width, height), "white")
    result.paste(diagram, ((width - diagram.width) // 2, (height - diagram.height) // 2))
    return result
