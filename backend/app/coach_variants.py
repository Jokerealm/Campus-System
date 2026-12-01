"""Construct illustrated variants from the same data as their solution, or use intact exam items."""

from __future__ import annotations

import io
import json
import math
import random
import re
from functools import lru_cache
from pathlib import Path
from urllib.parse import quote, unquote

from PIL import Image, ImageDraw, ImageFont


PAPERS = Path(__file__).resolve().parents[2] / "campus_p1/web_app/backend/papers"
ASSET_PREFIX = "/api/assets/campus_p1/web_app/backend/papers/"
from app.curriculum_data import load_catalog
from campus_p2.p2_teacher.curriculum_practice import stage_for_grade
from campus_p3.backend.core.subjects import SUBJECT_NAMES


@lru_cache(maxsize=1)
def _course_types():
    return {kind for c in load_catalog()["courses"] for kind in c["question_types"]}



def kind_of(value: str, stem: str = "") -> str:
    value = value.lower().strip() if isinstance(value, str) else ""
    for pattern, label in (
        (r"多选|多项|multiple_choice", "多选题"),
        (r"单选|选择|single_choice|^choice$", "选择题"),
        (r"填空|blank", "填空题"),
        (r"证明|proof", "证明题"),
        (r"判断|true_false", "判断题"),
        (r"解答|计算|简答|solution|short_answer", "解答题"),
    ):
        if re.search(pattern, value):
            return "证明题" if label == "解答题" and re.search("求证|证明[：:]", stem) else label
    if value in _course_types():
        return value
    if re.search(r"(?:^|\s)A[.．、：:].*?(?:^|\s)B[.．、：:]", stem, re.S):
        return "选择题"
    if re.search("求证|证明[：:]", stem):
        return "证明题"
    if re.search(r"_{2,}|填空", stem):
        return "填空题"
    return "其他"


def _spec(points, edges, labels, circles=()):
    # Transform real coordinates with one uniform scale. Lengths and angles stay consistent.
    bounds = list(points.values())
    for center, rim in circles:
        x, y = points[center]
        r = math.dist(points[center], points[rim])
        bounds.extend([(x - r, y - r), (x + r, y + r)])
    xs, ys = zip(*bounds)
    scale = min(245 / max(1, max(xs) - min(xs)), 128 / max(1, max(ys) - min(ys)))
    view = {
        name: [round(55 + (x - min(xs)) * scale, 2), round(158 - (y - min(ys)) * scale, 2)]
        for name, (x, y) in points.items()
    }
    captions = []
    for a, b, value, dx, dy in labels:
        ax, ay = view[a]
        bx, by = view[b]
        captions.append({"x": (ax + bx) / 2 + dx, "y": (ay + by) / 2 + dy, "text": value})
    arcs = [
        {"x": view[o][0], "y": view[o][1], "r": math.dist(points[o], points[a]) * scale} for o, a in circles
    ]
    return {"kind": "drawing", "points": view, "edges": list(edges), "labels": captions, "circles": arcs}


def geometric_variant(topic, kind, seed):
    if kind not in {"选择题", "填空题", "解答题", "证明题"}:
        return None
    rng = random.Random(seed)
    options = []
    unit = ""
    if re.fullmatch(r"直径所对的圆周角(?:定理)?|半圆所对的圆周角|圆周角定理(?:的应用)?", topic):
        r = rng.randint(3, 12)
        angle = rng.choice([24, 30, 35, 40, 45, 50, 55, 60, 65])
        turn = math.radians(2 * angle)
        pts = {"A": (-r, 0), "B": (r, 0), "C": (r * math.cos(turn), r * math.sin(turn)), "O": (0, 0)}
        edges = ["AB", "AC", "BC"]
        given = f"圆 O 的直径 AB={2 * r}，点 C 在半圆上，∠BAC={angle}°。"
        if kind == "证明题":
            # O is the midpoint of AB, E the midpoint of AC. OE is parallel to BC.
            pts["E"] = ((pts["A"][0] + pts["C"][0]) / 2, pts["C"][1] / 2)
            edges.append("OE")
            stem = f"AB 是半径为 {r} 的圆 O 的直径。点 C 在圆上且不同于 A、B，E 是 AC 的中点。求证 OE⊥AC。"
            return {
                "stem": stem,
                "answer": "OE⊥AC。",
                "solution": "O、E 分别是 AB、AC 的中点，所以 OE∥BC。"
                "AB 是圆 O 的直径，故 ∠ACB=90°，即 BC⊥AC。于是 OE⊥AC。",
                "diagram": _spec(pts, edges, [], ["OA"]),
            }
        ask, answer, unit = "求 ∠ABC 的度数。", 90 - angle, "°"
        solution = f"直径 AB 所对的圆周角 ∠ACB=90°。由三角形内角和，∠ABC=180°−90°−{angle}°={answer}°。"
        diagram = _spec(pts, edges, [], ["OA"])
    elif re.fullmatch(r"三角形(?:的)?中位线(?:定理|的性质)?", topic):
        width = rng.choice(range(6, 31, 2))
        left = rng.randint(1, width // 2)
        height = rng.randint(4, 14)
        pts = {
            "B": (0, 0),
            "C": (width, 0),
            "A": (left, height),
            "D": (left / 2, height / 2),
            "E": ((left + width) / 2, height / 2),
        }
        edges = ["AB", "BC", "AC", "DE"]
        diagram = _spec(pts, edges, [("B", "C", str(width), 0, 16)])
        given = f"在 △ABC 中，D、E 分别为 AB、AC 的中点，BC={width}。"
        if kind == "证明题":
            return {
                "stem": given + "求证四边形 BDEC 是梯形（BD 与 EC 不平行）。",
                "answer": "四边形 BDEC 是梯形。",
                "solution": "由三角形中位线定理，DE∥BC。BD、EC 分别在 AB、AC 上，所在直线交于 A，因此不平行。"
                "四边形 BDEC 只有一组对边平行，故为梯形。",
                "diagram": diagram,
            }
        ask, answer = "求 DE 的长度。", width // 2
        solution = f"D、E 分别为 AB、AC 的中点，所以 DE 是三角形中位线，DE=BC/2={width}/2={answer}。"
    elif kind == "证明题":
        return None
    elif re.fullmatch(r"(?:直角三角形的)?勾股定理(?:的应用)?", topic):
        a, b, c = rng.choice([(3, 4, 5), (5, 12, 13), (8, 15, 17)])
        scale = rng.randint(1, 9)
        a, b, c = a * scale, b * scale, c * scale
        given = f"在直角三角形 ABC 中，∠A=90°，AB={a}，AC={b}。"
        ask, answer = "求斜边 BC 的长度。", c
        solution = f"由勾股定理得 BC²=AB²+AC²={a}²+{b}²={c * c}。取正根，BC={c}。"
        diagram = _spec(
            {"A": (0, 0), "B": (a, 0), "C": (0, b)},
            ["AB", "AC", "BC"],
            [("A", "B", str(a), 0, 17), ("A", "C", str(b), -17, 0)],
        )
    elif re.fullmatch(r"三角形(?:的)?(?:三边关系|三边不等关系|三边关系定理)", topic):
        a = rng.randint(3, 11)
        b = rng.randint(a + 1, a + 8)
        c = rng.choice([n for n in range(b - a + 1, a + b) if n != a and n != b])
        height_x = (b * b + a * a - c * c) / (2 * a)
        diagram = _spec(
            {"A": (0, 0), "B": (a, 0), "C": (height_x, math.sqrt(b * b - height_x * height_x))},
            ["AB", "AC", "BC"],
            [("A", "B", str(a), 0, 18), ("A", "C", str(b), -12, -6), ("B", "C", "x", 12, -5)],
        )
        given = f"在三角形 ABC 中，AB={a}，AC={b}，BC=x。"
        ask = "下列哪个数可能是 x 的值？" if kind == "选择题" else "求 x 的取值范围。"
        solution = (
            f"三角形两边之差小于第三边，两边之和大于第三边，所以 {b}−{a}<x<{b}+{a}，即 {b - a}<x<{a + b}。"
        )
        answer = c if kind == "选择题" else f"{b - a}<x<{a + b}"
        options = [c, b - a, a + b, a + b + rng.randint(1, 4)]
    elif re.fullmatch(r"三角形(?:的)?内角和(?:定理)?(?:的应用)?", topic):
        a, b = rng.sample(range(30, 76, 5), 2)
        c = 180 - a - b
        k = math.sin(math.radians(b)) / math.sin(math.radians(c))
        diagram = _spec(
            {
                "A": (0, 0),
                "B": (10, 0),
                "C": (10 * k * math.cos(math.radians(a)), 10 * k * math.sin(math.radians(a))),
            },
            ["AB", "BC", "AC"],
            [("A", "A", str(a) + "°", 25, -10), ("B", "B", str(b) + "°", -26, -10)],
        )
        given = f"在三角形 ABC 中，∠A={a}°，∠B={b}°。"
        ask, answer, unit = "求 ∠C 的度数。", c, "°"
        solution = f"三角形内角和是 180°，所以 ∠C=180°−{a}°−{b}°={c}°。"
    else:
        return None
    if kind == "选择题":
        options = options or [answer, answer + 1, answer + 2, answer - 1]
        rng.shuffle(options)
        correct = "ABCD"[options.index(answer)]
        lines = [f"{letter}. {value}{unit}" for letter, value in zip("ABCD", options)]
        return {
            "stem": given + ask + "\n" + "\n".join(lines),
            "answer": correct,
            "solution": solution + f" 故选 {correct}。",
            "diagram": diagram,
        }
    end = "（填空）" if kind == "填空题" else "写出你的推导过程。"
    return {"stem": given + ask + end, "answer": f"{answer}{unit}", "solution": solution, "diagram": diagram}


@lru_cache(maxsize=1)
def bank():
    items = []
    for source in sorted(PAPERS.glob("*/paper.json")):
        paper = json.loads(source.read_text(encoding="utf-8-sig"))
        for q in paper.get("questions", []):
            topic_names = set((q.get("qwen_analysis") or {}).get("knowledge_points") or [])
            stem = (q.get("stem_text") or "").strip()
            answer, solution = q.get("answer"), q.get("solution")
            if not stem or not answer or not solution or answer == "略" or not topic_names:
                continue
            images = []
            for img in q.get("images", []):
                rel = Path(img.get("path") or "")
                if (
                    rel.parent.as_posix() != "assets"
                    or rel.suffix.lower() != ".png"
                    or not (source.parent / rel).is_file()
                ):
                    break
                images.append(
                    {
                        "url": ASSET_PREFIX + quote(source.parent.name) + "/assets/" + quote(rel.name),
                        "label": str(img.get("role") or "stem")
                        .replace("option_", "选项 ")
                        .replace("stem", "题图"),
                    }
                )
            else:
                lines = [f"{o['label']}. {o.get('text', '')}" for o in q.get("options", []) if o.get("label")]
                items.append(
                    (
                        topic_names,
                        kind_of(q.get("question_type"), stem),
                        {
                            "stem": "\n".join([stem, *lines]),
                            "answer": str(answer),
                            "solution": str(solution),
                            "diagram": {"kind": "bank", "images": images} if images else None,
                            "source": paper.get("source", {}).get("name") or source.parent.name,
                        },
                    )
                )
    return items


def _topic_key(name):
    name = re.sub(r"\s+", "", name).replace("与性质", "和性质").removesuffix("的应用")
    aliases = {
        "三角形的三边关系": "三角形三边关系",
        "三角形内角和": "三角形内角和定理",
        "三角形的内角和定理": "三角形内角和定理",
        "圆周角的性质": "圆周角定理",
        "平行线性质": "平行线的性质",
        "相似三角形性质": "相似三角形的性质",
        "相似三角形判定": "相似三角形的判定",
        "直角三角形的勾股定理": "勾股定理",
    }
    return aliases.get(name, name)


def matched_bank(topic, kind, original, seen, seed, require_diagram):
    def compact(stem):
        return re.sub(r"\s", "", stem)
    key = _topic_key(topic)
    candidates = [
        item
        for names, item_kind, item in bank()
        if key in {_topic_key(n) for n in names}
        and item_kind == kind
        and (item["diagram"] or not require_diagram)
        and compact(original) not in compact(item["stem"])
        and compact(item["stem"]) not in compact(original)
        and item["stem"] not in seen
    ]
    return random.Random(seed).choice(candidates) if candidates else None


def matched_course(ctx, topic, kind, seen, seed):
    catalog = load_catalog()
    stage = stage_for_grade(ctx["grade"])
    courses = {c["id"] for c in catalog["courses"] if c["subject"] == SUBJECT_NAMES.get(ctx["subject"])
               and c["stage"] == stage}
    candidates = []
    for q in catalog["questions"]:
        if q.get("listening") or q["course_id"] not in courses or q["topic"] != topic or kind_of(q["question_type"]) != kind:
            continue
        stem = "\n".join([q["stem"], *q["options"]])
        if q["stem"] in ctx["stem"] or ctx["stem"] in stem or stem in seen:
            continue
        candidates.append({"stem": stem, "answer": q["answer"], "solution": q["analysis"],
                           "diagram": None, "source": stage + "课标原创练习"})
    return random.Random(seed).choice(candidates) if candidates else None


def diagram_png(diagram):
    if not diagram:
        return None
    if diagram["kind"] == "bank":
        images = []
        for item in diagram["images"]:
            url = item["url"]
            if not url.startswith(ASSET_PREFIX):
                continue
            path = (PAPERS / unquote(url[len(ASSET_PREFIX) :])).resolve()
            if (
                path.parent.parent.parent != PAPERS
                or path.parent.name != "assets"
                or path.suffix.lower() != ".png"
            ):
                continue
            with Image.open(path) as img:
                pic = img.convert("RGBA")
                pic.thumbnail((1000, 700))
                images.append((item["label"].replace("选项 ", "").replace("题图", ""), pic))
        if not images:
            return None
        image = Image.new(
            "RGB", (max(i.width for _, i in images) + 30, sum(i.height + 25 for _, i in images)), "white"
        )
        draw = ImageDraw.Draw(image)
        y = 0
        for label, pic in images:
            draw.text((2, y + 4), label, fill="#263e63")
            image.paste(pic, (26, y), pic)
            y += pic.height + 25
    else:
        image = Image.new("RGB", (720, 400), "white")
        draw = ImageDraw.Draw(image)
        pts = {k: (x * 2, y * 2) for k, (x, y) in diagram["points"].items()}
        for circle in diagram.get("circles", []):
            x, y, r = (circle[k] * 2 for k in ("x", "y", "r"))
            draw.ellipse((x - r, y - r, x + r, y + r), outline="#245bab", width=3)
        for a, b in diagram["edges"]:
            draw.line([pts[a], pts[b]], fill="#245bab", width=4)
        font = ImageFont.load_default(size=23)
        for k, (x, y) in pts.items():
            draw.ellipse((x - 4, y - 4, x + 4, y + 4), fill="#245bab")
            draw.text((x - 18, y + 3), k, fill="#192e48", font=font)
        for item in diagram["labels"]:
            draw.text((item["x"] * 2, item["y"] * 2), item["text"], anchor="mm", font=font, fill="#152740")
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()
