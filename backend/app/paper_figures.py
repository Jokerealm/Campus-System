"""Print diagrams for verified question IDs. Do not infer figures from topic names."""
from __future__ import annotations

from base64 import b64decode
from functools import lru_cache
from io import BytesIO
from math import cos, radians, sin, sqrt
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFont, ImageOps

from app.curriculum_data import FIGURES

_JUNIOR = {
    "03", "06", "demo-01", "demo-02", "demo-05", "demo-07", "demo-08", "demo-11",
    "demo-12", "demo-16", "demo-18", "demo-21", "demo-22", "demo-24", "extension-04",
    "inquiry-01", "inquiry-03", "inquiry-04", "inquiry-05", "stem-03", "stem-04", "stem-05",
}
_SENIOR = {
    "02", "05", "06", "demo-01", "demo-02", "demo-05", "demo-11", "demo-13", "demo-14",
    "demo-16", "demo-19", "demo-22", "demo-24", "demo-27", "demo-28", "extension-04",
    "inquiry-04", "inquiry-05", "stem-03", "stem-05",
}
_ORIGINALS = {"junior-math-figure-bank": "river-reflection.png",
              "senior-math-figure-chord": "parabola-chord.png"}


def available(q):
    key = q.get("id", "")
    if key.startswith("uploaded-"):
        return bool(q.get("import_figure"))
    if key.startswith("junior-physics-"):
        from app import paper_physics_figures
        return paper_physics_figures.available(q)
    return (key in _ORIGINALS
            or (key.startswith("junior-math-") and key[12:] in _JUNIOR)
            or (key.startswith("senior-math-") and key[12:] in _SENIOR))


@lru_cache(maxsize=8)
def _font(size):
    for name in ("C:/Windows/Fonts/arial.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
                 "/System/Library/Fonts/Supplemental/Arial.ttf", "C:/Windows/Fonts/msyh.ttc"):
        if Path(name).is_file():
            return ImageFont.truetype(name, size)
    return ImageFont.load_default(size=size)


def _at(a, b, t=.5):
    return tuple(x+(y-x)*t for x, y in zip(a, b))


def _point(p):
    return (round((p[0]+120)*3), round((p[1]+120)*3))


class _Sketch:
    """Coordinates in a nominal 600 x 400 page, oversampled for crisp diagonals."""
    def __init__(self):
        self.image = Image.new("L", (2520, 1920), 255)
        self.pen = ImageDraw.Draw(self.image)

    def path(self, *pts, hidden=False, thin=False):
        width = 5 if thin else 8
        if hidden:
            for a, b in zip(pts, pts[1:]):
                n = max(1, round(abs(complex(*b)-complex(*a))/16))
                for i in range(n):
                    self.pen.line((_point(_at(a, b, i/n)), _point(_at(a, b, (i+.6)/n))), 20, 6)
        else:
            self.pen.line([_point(p) for p in pts], 0, width, joint="curve")

    def oval(self, center, rx, ry=None):
        x, y = center
        ry = ry or rx
        self.pen.ellipse((_point((x-rx, y-ry)), _point((x+rx, y+ry))), outline=0, width=8)

    def text(self, p, value, size=27):
        # Draw indices explicitly: Windows Arial does not contain U+2081.
        if isinstance(value, str) and value.endswith("₁"):
            self.text((p[0]-5, p[1]), value[:-1], size)
            self.text((p[0]+10, p[1]+9), "1", 19)
            return
        self.pen.text(_point(p), str(value), font=_font(size*3), anchor="mm", fill=0)

    def mark(self, p, name, dx=0, dy=-22):
        x, y = p
        self.pen.ellipse((_point((x-4, y-4)), _point((x+4, y+4))), fill=0)
        self.text((x+dx, y+dy), name)

    def arrow(self, a, b):
        self.path(a, b, thin=True)
        z = complex(*b)
        v = z-complex(*a)
        u = v/abs(v)
        self.pen.polygon([_point((p.real, p.imag)) for p in (z, z-u*(16+6j), z-u*(16-6j))], 0)

    def axes(self, o, left, right, top, bottom):
        x, y = o
        self.arrow((left, y), (right, y))
        self.arrow((x, bottom), (x, top))
        self.text((right+20, y), "x")
        self.text((x, top-22), "y")
        self.text((x-18, y-20), "O", 23)

    def tick(self, a, b, count=1):
        z = complex(*_at(a, b))
        v = complex(*b)-complex(*a)
        u = v/abs(v)
        for i in range(count):
            c = z + (i-(count-1)/2)*8*u
            self.path(*[(p.real, p.imag) for p in (c-10j*u, c+10j*u)])

    def corner(self, x, y, s=17):
        self.path((x, y-s), (x+s, y-s), (x+s, y), thin=True)

    def arc(self, center, r, start, end):
        x, y = center
        self.path(*[(x+r*cos(radians(t)), y-r*sin(radians(t))) for t in range(start, end+1)], thin=True)


def _junior(d, key):
    if key in ("03", "demo-05", "demo-12", "demo-22"):
        a, b, c = (300, 45), (92, 341), (508, 341)
        if key == "03":
            # AB = 5, BC = 10, with AB deliberately not equal to AC.
            a, b, c = (202, 124), (70, 300), (510, 300)
        if key == "demo-22":
            b, c = (180, 333), (420, 333)
        d.path(a, b, c, a)
        d.mark(a, "A")
        d.mark(b, "B", -21, 12)
        d.mark(c, "C", 21, 12)
        if key == "demo-22":
            m = _at(b, c)
            d.mark(m, "D", 0, 24)
            d.tick(b, m)
            d.tick(m, c)
            d.text((211, 176), 13)
            d.text((389, 176), 13)
            d.text((300, 393), 10)
            return
        t = {"03": .6, "demo-05": .4, "demo-12": .47}[key]
        u, v = _at(a, b, t), _at(a, c, t)
        d.mark(u, "D", -23, -6)
        d.mark(v, "E", 23, -6)
        if key == "demo-12":
            d.path(b, v)
            d.path(c, u)
            d.tick(a, u)
            d.tick(a, v)
        else:
            d.path(u, v)
            if key == "03":
                d.text((247, 205), 6)
                d.text((112, 150), 3)
                d.text((293, 354), "AB = 5")
            else:
                d.text((300, 255), "84 cm²")
                d.text((300, 392), "AD : DB = 2 : 3")
    elif key in ("06", "inquiry-03"):
        o, a, b = (300, 200), (140, 200), (460, 200)
        c = (344.8, 46.4)
        d.oval(o, 160)
        d.path(a, b, c, a)
        d.mark(a, "A", -24, 0)
        d.mark(b, "B", 24, 0)
        d.mark(c, "C", 6, -25)
        if key == "06":
            m = _at(b, c)
            d.mark(o, "O", 0, 24)
            d.mark(m, "D", 23, -10)
            d.tick(b, m)
            d.tick(m, c)
        else:
            m = (c[0], 200)
            d.path(c, m)
            d.corner(*m)
            d.mark(m, "D", 0, 23)
            d.text((245, 155), 8)
            d.text((385, 151), 6)
    elif key == "demo-07":
        o, p = (300, 205), (140, 85)
        d.oval(o, 160)
        d.path((140, 18), (140, 307))
        d.path((140, 205), (460, 205))
        d.path(p, _at(p, o, 1.95))
        for name, point, dx, dy in [
            ("A", (140, 205), -24, 0), ("B", (460, 205), 24, 0),
            ("P", p, -25, -8), ("C", _at(p, o, .2), 35, -2),
            ("D", _at(p, o, 1.8), 8, 35), ("O", o, -8, 24),
        ]:
            d.mark(point, name, dx, dy)
        d.text((225, 387), "PA = 6")
        d.text((370, 387), "PO = 10")
    elif key == "demo-18":
        d.oval((300, 190), 160)
        d.mark((300, 190), "O")
        d.path((172, 94), (428, 94))
        d.path((204, 318), (396, 318))
        d.text((300, 122), "16 cm")
        d.text((300, 386), "d = 6 cm,  8 cm")
    elif key == "inquiry-05":
        a, b, c, e = (190, 65), (550, 65), (410, 335), (50, 335)
        d.path(a, b, c, e, a, c)
        d.path(b, e)
        for p, label, dy in [(a, "A", -22), (b, "B", -22), (c, "C", 22), (e, "D", 22)]:
            d.mark(p, label, 0, dy)
        o = _at(a, c)
        d.mark(o, "O", 0, 27)
        for p in (a, b, c, e):
            d.tick(o, p, 1 if p in (a, c) else 2)
    elif key == "stem-03":
        a, b, c, e = (60, 200), (345, 48), (540, 200), (345, 352)
        d.path(a, b, c, e, a, c)
        d.mark(a, "A", -22, 0)
        d.mark(b, "B")
        d.mark(c, "C", 22, 0)
        d.mark(e, "D", 0, 23)
        for p in (b, e):
            d.tick(a, p)
            d.tick(c, p, 2)
    elif key in ("demo-08", "demo-24", "stem-04"):
        d.axes((240, 288), 25, 540, 35, 405 if key == "demo-08" else 370)
        if key == "demo-08":
            d.mark((280, 208), "A(1, 2)", 32, -23)
            d.mark((520, 128), "B(7, 4)", -22, -23)
        elif key == "demo-24":
            d.mark((150, 243), "A(−2, 1)")
            d.mark((420, 63), "B(4, 5)")
        else:
            d.mark((120, 108), "P(−2, 3)")
    else:
        _measurement(d, key)


def _measurement(d, key):
    if key in ("demo-01", "demo-11", "inquiry-01"):
        x = 150 if key == "inquiry-01" else 75
        y = 50 if key == "inquiry-01" else 87.5
        d.path((x, y), (600-x, y), (600-x, 400-y), (x, 400-y), (x, y))
        if key == "inquiry-01":
            d.path((x, y), (600-x, 400-y))
            d.path((x, 400-y), (600-x, y))
            d.text((300, 380), "72 cm²")
        elif key == "demo-11":
            d.text((300, 349), "√12 cm")
            d.text((582, 200), "√3 cm")
        else:
            d.text((38, 200), "x")
            d.path((20, y), (580, y))
            for i in range(35, 575, 17):
                d.path((i, y), (i+10, y-14), thin=True)
    elif key == "extension-04":
        d.path((30, 310), (100, 142), (230, 310), (30, 310))
        d.path((276, 310), (381, 58), (576, 310), (276, 310))
        d.text((130, 336), 2)
        d.text((426, 336), 3)
    elif key == "demo-02":
        d.path((180, 22), (180, 339), (450, 339))
        d.path((180, 51), (264, 339))
        d.path((180, 99), (360, 339), hidden=True)
        d.text((260, 160), "5 m")
        d.text((222, 365), "1.4 m", 23)
        d.text((270, 401), "3 m", 24)
        d.corner(180, 339)
    elif key == "demo-16":
        d.path((43, 340), (560, 340))
        d.path((270, 38), (270, 340))
        d.path((270, 38), (471.333, 340), hidden=True)
        d.path((90, 296.857), (90, 340))
        d.path((90, 296.857), (118.762, 340), hidden=True)
        d.text((39, 284), "1.2 m")
        d.text((105, 366), "0.8 m")
        d.text((373, 366), "5.6 m")
    elif key == "demo-21":
        d.path((60, 144), (60, 180), (492, 180), (60, 144))
        d.corner(60, 180, 10)
        d.text((6, 162), "0.9 m")
        d.text((288, 132), "1 : 12")
    elif key == "inquiry-04":
        a, b, c, e = (82, 330-145*sqrt(3)), (82, 330), (227, 330), (517, 330)
        d.path(a, b, e, a, c)
        d.corner(*b)
        for name, point in zip("ABCD", (a, b, c, e)):
            d.mark(point, name, -23 if name == "A" else 0, 0 if name == "A" else 24)
        d.arc(c, 46, 120, 180)
        d.arc(e, 62, 150, 180)
        d.text((148, 283), "60°")
        d.text((397, 300), "30°")
        d.text((372, 355), "20 m")
    elif key == "stem-05":
        d.path((71, 294), (71, 330), (503, 330), (503, 294-144*sqrt(3)))
        d.path((71, 294), (503, 294-144*sqrt(3)))
        d.path((71, 294), (190, 294), hidden=True)
        d.arc((71, 294), 60, 0, 30)
        d.text((182, 265), "30°")
        d.text((293, 359), "18 m")
        d.text((18, 310), "1.5 m")


def _solid(d, key):
    if key == "demo-19":
        d.path((90, 309), (300, 29), (510, 309))
        d.oval((300, 309), 210, 54)
        d.oval((300, 169), 105, 27)
        d.path((300, 29), (300, 309), (510, 309), hidden=True)
        d.text((347, 134), "2 cm", 22)
        d.text((394, 333), "3 cm", 23)
        d.text((300, 397), "h = 4 cm")
        return
    if key == "inquiry-05":
        a, b, c = (44, 327), (368, 327), (160.64, 171.48)
        e, f, g = (224, 207), (548, 207), (340.64, 51.48)
        d.path(a, b, c, a)
        d.path(c, g, f, b)
        d.path(a, e, f, hidden=True)
        d.path(e, g, hidden=True)
        d.text((70, 225), "6 cm")
        d.text((238, 270), "8 cm")
        d.text((479, 293), "12 cm")
        d.path((148.64, 187.48), (164.64, 199.48), (176.64, 183.48), thin=True)
        return

    box = key == "demo-24"
    x, y, side, rise, dx, dy = (170, 362, 104, 300, 74, -61) if box else (119, 350, 222, 222, 133, -83)
    a, b, c, e = (x, y), (x+side, y), (x+side+dx, y+dy), (x+dx, y+dy)
    f, g, h, i = [(u, v-rise) for u, v in (a, b, c, e)]
    d.path(a, b, c, h, i, f, g, b)
    d.path(a, f)
    d.path(g, h)
    d.path(a, e, c, hidden=True)
    d.path(e, i, hidden=True)
    if box:
        d.mark(a, "O", -22, 17)
        d.mark(h, "P", 20, -17)
        d.path(a, h, hidden=True)
        d.text((221, y+23), 3)
        d.text((147, 313), 4)
        d.text((134, 211), 12)
        d.text((308, 382), "x")
        d.text((224, 275), "y")
        d.text((143, 46), "z")
        return
    for p, label, u, v in zip((a, b, c, e, f, g, h, i), ("A","B","C","D","A₁","B₁","C₁","D₁"),
                               (-21, 16, 23, -23, -27, -15, 26, -5), (13, 22, 5, -7, -7, -25, 0, -25)):
        d.mark(p, label, u, v)
    if key == "demo-05":
        d.path(_at(a, b), _at(b, c), hidden=True)
        d.mark(_at(a, b), "M", 0, 25)
        d.mark(_at(b, c), "N", 15, 23)
        d.text((94, 230), "2")
    else:
        d.path(b, e, hidden=True)


def _senior(d, key):
    if key in ("05", "demo-05", "demo-19", "demo-24", "inquiry-05"):
        _solid(d, key)
    elif key == "06":
        a, b, c = (110, 334), (510, 334), (270, 334-160*sqrt(3))
        d.path(a, b, c, a)
        d.mark(a, "A", -21, 12)
        d.mark(b, "B", 21, 12)
        d.mark(c, "C")
        d.arc(a, 48, 0, 60)
        d.text((184, 291), "60°")
        d.text((310, 361), 5)
        d.text((164, 181), 4)
    elif key == "demo-27":
        o, a, b = (237, 315), (145.5, 315-91.5*sqrt(3)), (542, 315)
        d.path(a, o, b, a)
        d.mark(o, "O", 0, 23)
        d.mark(a, "A", -16, -24)
        d.mark(b, "B", 22, 0)
        d.arc(o, 53, 0, 120)
        d.text((273, 246), "120°")
        d.text((134, 253), "3 km")
        d.text((385, 340), "5 km")
    elif key == "inquiry-04":
        o, a, b = (190, 350), (430, 350), (250, 350-180*sqrt(3))
        d.arrow(o, a)
        d.arrow(a, b)
        d.arrow(a, (430, 32))
        d.mark(o, "O", -22, 0)
        d.mark(b, "B", -22, 0)
        d.mark(a, "A", 21, 17)
        d.text((430, 10), "N")
        d.arc(a, 69, 90, 120)
        d.text((399, 237), "30°")
        d.text((285, 209), "6 km")
        d.text((302, 373), "4 km")
    elif key == "02":
        d.axes((301, 200), 35, 560, 13, 386)
        d.oval((301, 200), 216, 144)
        x = 301+72*sqrt(5)
        d.path((x, 104), (x, 296))
        d.mark((x, 104), "A", 20, -17)
        d.mark((x, 296), "B", 20, 17)
        d.mark((x, 200), "F", -22, 19)
    elif key in ("demo-02", "extension-04"):
        if key == "demo-02":
            d.axes((300, 200), 68, 508, -2, 383)
            d.oval((300, 200), 165)
            d.mark((333, 134), "P(1, 2)", 55, 0)
        else:
            d.axes((244, 200), 56, 550, -2, 394)
            d.oval((309, 200), 65*sqrt(5))
            d.path((86, 358), (409, 35))
            d.text((450, 33), "y=x")
    else:
        _vectors(d, key)


def _vectors(d, key):
    if key in ("demo-01", "demo-14"):
        d.axes((285, 328) if key == "demo-01" else (235, 199), 30, 536, 29, 379)
        if key == "demo-01":
            d.path(*[(285+93*x/100, 328-93*(x/100)**2) for x in range(-175, 176)])
            d.mark((285, 188.5), "A", 22, 0)
        else:
            d.path(*[(235+24*(y/10)**2/8, 199-24*y/10) for y in range(-76, 77)])
    elif key in ("demo-11", "stem-03"):
        a, b, c = (140, 325), (460, 325), (300, 85) if key == "demo-11" else (220, 85)
        d.path(a, b)
        d.path(c, b)
        if key == "stem-03":
            d.mark(_at(b, c), "D", 25, -14)
        d.mark(a, "A", -21, 14)
        d.mark(b, "B", 21, 14)
        d.mark(c, "C")
    elif key == "demo-28":
        d.axes((300, 203), 30, 550, 45, 351)
        d.mark((162, 203), "A(−2, 0)")
        d.mark((438, 203), "B(2, 0)")
    elif key == "demo-16":
        d.axes((303, 200), 62, 530, -5, 390)
        d.oval((303, 200), 164)
        d.path((303, 200), (171.8, 101.6))
        d.arc((303, 200), 60, 0, 143)
        d.text((340, 116), "α")
    elif key == "demo-22":
        # Equal units on both axes; do not draw the unknown resultant.
        d.arrow((133, 322), (453, 322))
        d.arrow((133, 322), (253, 322-120*sqrt(3)))
        d.text((293, 350), "|v| = 4")
        d.text((127, 197), "|u| = 3")
    elif key in ("demo-13", "stem-05"):
        # Oblique projection of a patch of the plane defined by its normal.
        if key == "demo-13":
            # n=(2,-1,2), in-plane vectors (1,2,0), (0,2,1)
            d.path((66, 327), (376, 327), (534, 135), (224, 135), (66, 327))
            d.path((208, 396), (300, 231), hidden=True)
            d.path((300, 231), (415, 24))
            d.text((443, 30), "l")
            d.text((119, 302), "α")
        else:
            d.axes((295, 217), 35, 546, 28, 378)
            d.arrow((406, 118), (120, 373))
            d.text((103, 382), "z")
            # x + 2y - 2z = 0, projected along the three axis directions.
            d.path((158, 71), (518, 225), (432, 363), (72, 209), (158, 71))
            d.text((166, 107), "α")


def draw(q, width: int, height: int) -> Image.Image:
    if q.get("id", "").startswith("junior-physics-"):
        from app import paper_physics_figures
        return paper_physics_figures.draw(q, width, height)
    if not available(q):
        raise ValueError("本题没有配套的几何图。")
    key = q["id"]
    if key.startswith("uploaded-"):
        with Image.open(BytesIO(b64decode(q["import_figure"])), formats=["PNG"]) as source:
            image = source.convert("RGB")
    elif key in _ORIGINALS:
        with Image.open(FIGURES / _ORIGINALS[key]) as source:
            image = ImageOps.autocontrast(source.convert("L"))
        if key == "junior-math-figure-bank":
            # Keep the printed bank and labeled points. Omit the caption below
            # the axis to leave room to construct a reflection on the sheet.
            image = ImageOps.expand(image.crop((0, 0, image.width, 696)), (0, 0, 0, 315), fill=255)
    else:
        sketch = _Sketch()
        (_junior if key.startswith("junior") else _senior)(sketch, key[12:])
        bbox = ImageChops.invert(sketch.image).getbbox()
        if bbox is None:
            raise ValueError("未找到题目对应的几何图。")
        image = sketch.image.crop(bbox)
    pad = min(width, height) // 28
    image = ImageOps.contain(image, (width-2*pad, height-2*pad), Image.Resampling.LANCZOS)
    result = Image.new("RGB", (width, height), "white")
    result.paste(image, ((width-image.width)//2, (height-image.height)//2))
    return result
