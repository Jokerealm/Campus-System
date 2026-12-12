"""Guided previews. A worked example and the student's questions are always distinct."""
from collections import defaultdict
from functools import lru_cache
import json
from pathlib import Path

from app.curriculum_data import load_catalog
from app.learning_coach import grading_mode


def _check(key, stem, answer, why, *options):
    multiple = "、" in answer
    return {
        "id": key, "stem": stem, "answer": answer, "analysis": why,
        "grading": ("multiple" if multiple else "choice") if options else "number",
        "question_type": ("多项选择" if multiple else "单项选择") if options else "数字填空",
        "options": [f"{letter}. {option}" for letter, option in zip("ABCDEFGH", options)],
    }


# The IDs match the local narrated lessons in frontend/src/lesson-videos/catalogue.ts.
_VIDEO = [
    {
        "id": "triangle-range", "stage": "初中", "subject": "数学", "topic": "三角形三边关系",
        "guide": "把两条木棒的一端连在一起，想象它们从重叠到完全展开。另一端的距离在哪两种情况下不能成为第三条边？",
        "questions": [
            _check("tri-bounds", "两条边分别为 5 cm 和 8 cm，第三边长为 x cm。哪个范围正确？", "B",
                   "两边之差为 3，两边之和为 13。取任一端点时三点共线，所以两端都是严格不等号。",
                   "3 ≤ x ≤ 13", "3 < x < 13", "5 < x < 8", "0 < x < 13"),
            _check("tri-select", "两条边长分别为 6 cm 和 10 cm。以下哪些木棒可以作第三边？", "B、C",
                   "第三边要大于 10−6=4 cm，且小于 10+6=16 cm。5 cm 与 15 cm 同时满足两个条件。",
                   "4 cm", "5 cm", "15 cm", "16 cm"),
            _check("tri-count", "两边分别为 7 cm 和 9 cm，第三边的长度为整数厘米。第三边有多少种不同的长度？", "13",
                   "2 < x < 16，可取从 3 到 15 的全部整数。含首尾两项共有 15−3+1=13 种。"),
        ],
    },
    {
        "id": "linear-two-points", "stage": "初中", "subject": "数学", "topic": "一次函数解析式",
        "guide": "读出两点之间横坐标与纵坐标的变化量。先求斜率，再代入一点求截距，最后用另一点核对。",
        "questions": [
            _check("line-k", "一次函数的图像经过 (2, 5) 和 (6, 13)，斜率是多少？", "2",
                   "横坐标增加 4 时，纵坐标增加 8，斜率为 (13−5)÷(6−2)=2。"),
            _check("line-b", "直线 y=−3x+b 经过 (−1, 5)，求 b。", "2",
                   "代入得 5=(−3)×(−1)+b，故 b=5−3=2。注意负数乘负数为正数。"),
            _check("line-pair", "哪一个一次函数的图像同时经过 (−2, 7) 和 (1, 1)？", "C",
                   "斜率为 (1−7)÷(1+2)=−2。用 (1, 1) 求得截距为 3。再代入 x=−2，得到 y=7。",
                   "y=2x+3", "y=−2x−3", "y=−2x+3", "y=2x−1"),
        ],
    },
    {
        "id": "horizontal-projectile", "stage": "高中", "subject": "物理", "topic": "平抛运动",
        "guide": "把轨迹分解为水平和竖直两个方向。留意两个方向共用的时间，以及决定落地时间的条件。",
        "questions": [
            _check("flight-time", "小球从 45 m 高处水平抛出。忽略空气阻力，取 g=10 m/s²。经过多少秒落地？", "3",
                   "竖直方向初速度为零，45=10×t²÷2，取时间的正值 t=3 s。"),
            _check("flight-speed", "小球以 12 m/s 的初速度做平抛运动，落地时竖直分速度大小为 5 m/s。忽略空气阻力，落地速率为多少？", "D",
                   "水平速度仍为 12 m/s，两个分速度互相垂直。合速度的大小是 √(12²+5²)=13 m/s。",
                   "5 m/s", "7 m/s", "12 m/s", "13 m/s"),
            _check("flight-change", "在同一高度向同一水平地面平抛小球，初速度变为原来的 2 倍。忽略空气阻力，下列哪些量保持不变？", "A、C",
                   "高度和重力加速度不变，所以落地时间不变，竖直分速度也不变。水平分速度和水平射程均变为原来的 2 倍。",
                   "落地时间", "水平射程", "落地时竖直分速度", "落地时水平分速度"),
        ],
    },
]

# These topics have two near-identical bank questions. Use different material
# for the worked example so it cannot give away the practice answer.
_EXAMPLES = {
    "junior-chemistry-物质分类": _check(
        "pure-example", "一只密闭瓶内仅含氧气和氮气。两种气体均匀混合后，瓶中气体属于哪一类？", "B",
        "氧气和氮气是两种不同的物质。气体即使混合得十分均匀，组成它的物质仍然有两种。", "纯净物", "混合物"),
    "junior-biology-细胞结构": _check(
        "cell-example", "观察成熟植物细胞时，细胞中央占据很大空间、内含细胞液的结构是什么？", "A",
        "成熟植物细胞往往有一个较大的中央液泡，内部的细胞液中含有水和多种溶质。", "液泡", "细胞核", "细胞膜"),
}


@lru_cache(maxsize=1)
def lessons() -> dict[str, dict]:
    catalog = load_catalog()
    guides = json.loads(Path(__file__).with_name("preview_guides.json").read_text(encoding="utf-8"))
    result = {v["id"]: {**v, "video": True} for v in _VIDEO}
    grouped = defaultdict(list)
    for q in catalog["questions"]:
        grouped[q["course_id"], q["topic"]].append({**q, "grading": grading_mode(q)})
    for course in catalog["courses"]:
        subject = course["subject"]
        for topic in course["topics"]:
            pool = grouped[course["id"], topic]
            key = f"{course['id']}-{topic}"
            # Keep at least one objective check, then favour a named worked example.
            first = next((q for q in pool if q["options"]), pool[0])
            others = [q for q in pool if q is not first]
            example = next((q for q in others if q.get("example_title")), others[0] if others else None)
            remaining = [q for q in others if q is not example]
            remaining.sort(key=lambda q: bool(q["options"]))
            result[key] = {
                "id": key, "stage": course["stage"], "subject": subject, "topic": topic, "video": False,
                "guide": guides.get(course["id"], {}).get(topic, ""),
                "example": _EXAMPLES.get(key, example), "questions": [first, *remaining[:1]],
            }
    return result
