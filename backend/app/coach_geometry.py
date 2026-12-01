"""Build a problem and its drawing from checked Euclidean relations."""

import itertools
import math
import random
import re

from app.coach_variants import _spec


GEOMETRY_PROMPT = """
命制一道与原题同知识点、同题型的几何练习。仅用以下可核验的几何语言，勿提供 SVG、HTML 或代码。
输出 JSON：topic、question_type、points(3~16个单个大写字母点名到二维数坐标的对象)，edges(如["AB","BC","CA"])，
circles(如["OA"]表示圆心O、过A)，givens(给定条件数组)，goal(目标)，solution(只用公开条件的严格推导，不引用幕后坐标)。
条件和目标的对象均为 {kind,refs,value?}，refs 按顺序拼接点名。
数值关系 length(AB)、angle(ABC，B为顶点)、ratio(ABCD，AB/CD)、area(ABC，三角形面积)的给定条件须写数值 value。
布尔关系 parallel(ABCD)、perpendicular(ABCD)、equal_length(ABCD)、equal_angle(ABCDEF)、
midpoint(MAB 表示 M 是 AB 中点)、between(MAB 表示 M 在线段 AB 内)、on_circle(POA 表示 P 在圆 O 上，A 是圆上一点)、
tangent(ABOP 表示 AB 在 P 点与圆 O 相切)、similar(ABCDEF)、congruent(ABCDEF)。
给出全部必要的点线关系；图形上的视觉巧合不能当条件。系统会写明点名各异，圆的定义及其过点；其余圆上点须在 givens 表述，涉及的线段应画出。
证明题必须提供一个布尔 goal，其余提供一个数值 goal。不可直接把目标作为条件。数值全部用 1 到 3 位有效数字或易检验的角，
让条件唯一确定答案。输出的坐标必须满足所有给定和目标，solution 最后必须给出结论。若该语言无法表达本题考点，返回 unsupported:true。
"""


def _vector(a, b):
    return b[0] - a[0], b[1] - a[1]


def _cross(a, b):
    return a[0] * b[1] - a[1] * b[0]


def _dot(a, b):
    return a[0] * b[0] + a[1] * b[1]


def _dist(a, b):
    return math.dist(a, b)


def _angle(a, b, c):
    u, v = _vector(b, a), _vector(b, c)
    return math.degrees(math.atan2(abs(_cross(u, v)), _dot(u, v)))


def _near(a, b):
    return math.isclose(a, b, abs_tol=0.002, rel_tol=0.0002)


def _claim(raw, points, circles):
    kind, ref = raw["kind"], raw["refs"]
    lengths = {
        "length": 2,
        "angle": 3,
        "ratio": 4,
        "area": 3,
        "parallel": 4,
        "perpendicular": 4,
        "equal_length": 4,
        "equal_angle": 6,
        "midpoint": 3,
        "between": 3,
        "on_circle": 3,
        "tangent": 4,
        "similar": 6,
        "congruent": 6,
    }
    if not isinstance(ref, str) or len(ref) != lengths[kind]:
        raise ValueError("invalid relation")
    p = [points[key] for key in ref]

    def segment(i, j):
        u = _vector(p[i], p[j])
        if math.hypot(*u) < 1e-5:
            raise ValueError("zero-length segment")
        return u

    if kind == "length":
        segment(0, 1)
        return f"线段 {ref} 的长度", _dist(*p)
    if kind == "angle":
        segment(1, 0)
        segment(1, 2)
        return f"∠{ref} 的度数", _angle(*p)
    if kind == "ratio":
        segment(0, 1)
        segment(2, 3)
        return f"{ref[:2]}/{ref[2:]}", _dist(*p[:2]) / _dist(*p[2:])
    if kind == "area":
        return f"△{ref} 的面积", abs(_cross(segment(0, 1), segment(0, 2))) / 2
    if kind in {"parallel", "perpendicular", "equal_length"}:
        u, v = segment(0, 1), segment(2, 3)
        if set(ref[:2]) == set(ref[2:]):
            raise ValueError("trivial identity")
        if kind == "equal_length":
            return f"{ref[:2]}={ref[2:]}", _near(math.hypot(*u), math.hypot(*v))
        length_product = math.hypot(*u) * math.hypot(*v)
        if kind == "parallel":
            distinct_lines = abs(_cross(u, _vector(p[0], p[2]))) > 1e-4
            return f"{ref[:2]}∥{ref[2:]}", distinct_lines and abs(_cross(u, v)) / length_product < 0.0002
        return f"{ref[:2]}⊥{ref[2:]}", abs(_dot(u, v)) / length_product < 0.0002
    if kind in {"between", "midpoint"}:
        if len(set(ref)) != 3:
            raise ValueError("invalid midpoint")
        a, b, c = p
        on = _near(_dist(a, b) + _dist(a, c), _dist(b, c))
        return (
            (f"{ref[0]} 是 {ref[1:]} 的中点", on and _near(_dist(a, b), _dist(a, c)))
            if kind == "midpoint"
            else (f"{ref[0]} 在线段 {ref[1:]} 内", on)
        )
    if kind == "on_circle":
        if ref[0] == ref[1] or ref[1:] not in circles:
            raise ValueError("unknown circle or center used as rim")
        return f"{ref[0]} 在以 {ref[1]} 为圆心、过 {ref[2]} 的圆上", _near(
            _dist(p[0], p[1]), _dist(p[1], p[2])
        )
    if kind == "tangent":
        u, v = segment(0, 1), segment(2, 3)
        matching = any(
            c[0] == ref[2] and _near(_dist(points[c[0]], points[c[1]]), _dist(p[2], p[3])) for c in circles
        )
        on_line = abs(_cross(u, _vector(p[0], p[3]))) / math.hypot(*u) < 0.002
        return f"直线 {ref[:2]} 与圆 {ref[2]} 相切于 {ref[3]}", matching and on_line and abs(_dot(u, v)) / (
            math.hypot(*u) * math.hypot(*v)
        ) < 0.0002
    if kind == "equal_angle":
        if len(set(ref[:3])) != 3 or len(set(ref[3:])) != 3:
            raise ValueError("invalid angle")
        return f"∠{ref[:3]}=∠{ref[3:]}", _near(_angle(*p[:3]), _angle(*p[3:]))
    if set(ref[:3]) == set(ref[3:]) or len(set(ref[:3])) != 3 or len(set(ref[3:])) != 3:
        raise ValueError("invalid triangle")
    for i in (0, 3):
        if abs(_cross(segment(i, i + 1), segment(i, i + 2))) < 0.001:
            raise ValueError("degenerate triangle")
    ratios = [_dist(p[i], p[(i + 1) % 3]) / _dist(p[i + 3], p[(i + 1) % 3 + 3]) for i in range(3)]
    if kind == "similar":
        return f"△{ref[:3]}∽△{ref[3:]}", all(_near(r, ratios[0]) for r in ratios)
    return f"△{ref[:3]}≌△{ref[3:]}", all(_near(r, 1) for r in ratios)


def construct(data, topic, kind, seed):
    if (
        data.get("unsupported")
        or data.get("topic") != topic
        or data.get("question_type") != kind
        or kind not in {"选择题", "填空题", "解答题", "证明题"}
    ):
        raise ValueError("incompatible geometry")
    pts = data["points"]
    if not isinstance(pts, dict) or not 3 <= len(pts) <= 16:
        raise ValueError("invalid point count")
    for name, xy in pts.items():
        if (
            not re.fullmatch("[A-Z]", name)
            or not isinstance(xy, list)
            or len(xy) != 2
            or not all(type(v) in (float, int) and math.isfinite(v) and abs(v) <= 1000 for v in xy)
        ):
            raise ValueError("invalid point")
    if any(_dist(a, b) < 0.02 for a, b in itertools.combinations(pts.values(), 2)):
        raise ValueError("coincident points")
    if not any(
        abs(_cross(_vector(a, b), _vector(a, c))) > 0.01
        for a, b, c in itertools.combinations(pts.values(), 3)
    ):
        raise ValueError("collinear drawing")
    edges, circles = data["edges"], data.get("circles", [])
    if (
        not isinstance(edges, list)
        or not isinstance(circles, list)
        or len(edges) > 50
        or len(circles) > 5
        or not (edges or circles)
    ):
        raise ValueError("invalid drawing")
    for ref in [*edges, *circles]:
        if not isinstance(ref, str) or len(ref) != 2 or ref[0] == ref[1] or any(k not in pts for k in ref):
            raise ValueError("invalid segment or circle")
    if set("".join(edges + circles)) != set(pts):
        raise ValueError("unconnected point")
    goal = data["goal"]
    givens = data["givens"]
    if not isinstance(givens, list) or not 1 <= len(givens) <= 18:
        raise ValueError("no givens")
    lines = [f"圆 {c[0]} 以 {c[0]} 为圆心、过点 {c[1]}" for c in circles]
    for fact in givens:
        name, calculated = _claim(fact, pts, circles)
        if (goal["kind"], goal["refs"]) == (fact["kind"], fact["refs"]):
            raise ValueError("given is goal")
        if type(calculated) is bool:
            if not calculated:
                raise ValueError("false given")
            lines.append(name)
        else:
            expected = float(fact["value"])
            if not math.isfinite(expected) or not _near(expected, calculated):
                raise ValueError("measurement mismatch")
            lines.append(f"{name}为 {expected:g}" + ("°" if fact["kind"] == "angle" else ""))
    target, value = _claim(goal, pts, circles)
    if (type(value) is bool) != (kind == "证明题") or value is False:
        raise ValueError("invalid goal")
    stem = "如图，" + "、".join(pts) + " 为互不重合的点。" + "，".join(dict.fromkeys(lines)) + "。\n"
    if kind == "证明题":
        stem += "求证：" + target + "。"
        answer = target + "。"
    else:
        unit = "°" if goal["kind"] == "angle" else ""
        numeric = round(value, 2)
        if numeric <= 0:
            raise ValueError("non-positive measurement")
        answer = f"{numeric:g}{unit}"
        stem += "求" + target + "。"
        if abs(value - numeric) > 1e-7:
            stem += "（结果保留两位小数。）"
        if kind == "选择题":
            rng = random.Random(seed)
            distances = [numeric + offset for offset in (-3, -2, -1, 1, 2, 3) if numeric + offset > 0]
            choices = [numeric, *rng.sample(distances, 3)]
            rng.shuffle(choices)
            stem += "\n" + "\n".join(f"{c}. {n:g}{unit}" for c, n in zip("ABCD", choices))
            answer = "ABCD"[choices.index(numeric)]
    solution = data["solution"]
    if not isinstance(solution, str) or not solution.strip():
        raise ValueError("empty solution")
    diagram = _spec(pts, edges, [], circles)
    return {
        "stem": stem,
        "answer": answer,
        "solution": solution,
        "diagram": diagram,
        "source": "AI 几何变式 · 图形校验",
    }
