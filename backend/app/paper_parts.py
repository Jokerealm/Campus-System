"""Subject-aware writing areas. Prompts describe tasks, never marking steps."""
from copy import deepcopy
from functools import lru_cache
import json
import math
from pathlib import Path
import re
import unicodedata


@lru_cache(maxsize=1)
def _templates():
    tables = {}
    for name in ("paper_math_physics_parts.json", "paper_chemistry_parts.json"):
        tables.update(json.loads(Path(__file__).with_name(name).read_text(encoding="utf-8")))
    return tables


def _subject(q, paper):
    value = q.get("course_id") or paper.get("course_id") or q.get("subject") or paper.get("subject", "")
    value = str(value).split("-")[-1].lower()
    return {"数学": "math", "物理": "physics", "化学": "chemistry", "语文": "chinese",
            "政治": "civics", "道德与法治": "civics", "历史": "history", "地理": "geography"}.get(value, value)


def _part(kind, rows):
    return {"kind": kind, "rows": min(20, rows), "label": "", "suffix": ""}


def _numbered(stem):
    # Require a sequence beginning at one. A coordinate or an isolated (2)
    # in an equation must not split an exercise.
    raw = re.sub(r"[①-⑫]", lambda m: f"({ord(m[0])-ord('①')+1})", stem)
    value = unicodedata.normalize("NFKC", raw)
    for pattern in (r"\(\s*(\d{1,2})\s*\)", r"(?:^|[\n:;。?])\s*(\d{1,2})(?:、|\.(?!\d))"):
        markers = list(re.finditer(pattern, value))
        if 2 <= len(markers) <= 12 and all(int(m[1]) == i for i, m in enumerate(markers, 1)):
            return [value[m.end():markers[i+1].start() if i+1 < len(markers) else None]
                    for i, m in enumerate(markers)]
    return []


def writing_areas(paper, q, kind, rows):
    if kind == "choice":
        return kind, rows, []
    subject = _subject(q, paper)
    task = q.get("question_type", "")
    stem = q.get("stem", "")
    if subject in ("math", "physics", "chemistry"):
        if parts := _templates().get(q.get("id")):
            return "parts", rows, deepcopy(parts)
        questions = _numbered(stem)
        if questions:
            parts = []
            for text in questions:
                if re.search(r"_{2,}|填空|填入|填写", text):
                    parts.append(_part("fill", 1))
                elif re.search(r"画出|作图|绘制", text):
                    parts.append(_part("grid", 6))
                elif re.search(r"解释|说明原因|简述", text):
                    parts.append(_part("lines", 3))
                elif subject == "chemistry" and not re.search(r"计算|推导|写出.*过程", text):
                    parts.append(_part("fill", 1))
                else:
                    parts.append(_part("blank", max(4, math.ceil(rows/len(questions)))))
            return "parts", rows, parts
        if subject == "chemistry":
            # Count printed blanks, not commas or semicolons in a solution.
            blanks = len(re.findall(r"_{2,}|＿{2,}|﹍{2,}|[（(]\s{1,}[）)]", stem))
            if 2 <= blanks <= 12:
                return "parts", rows, [_part("fill", 1) for _ in range(blanks)]
            if "填空" in task or blanks == 1:
                return "fill", min(4, max(1, math.ceil(len(q.get("answer", ""))/36))), []
            if "数据分析" in task and re.search("质量|求|计算", stem):
                return "blank", max(5, rows), []
        elif kind not in ("grid", "essay") and re.search(r"计算|推导|应用|解答|证明|数据分析|实验分析", task):
            return "blank", max(5, rows), []
    # A word-count constraint in an argument or source analysis specifies
    # writing space; only a composition needs a square per character.
    if (subject in ("history", "civics", "geography") and kind != "grid" and "计算" not in task
            or subject == "chinese" and ("写作" not in task and "作文" not in task or "一段" in stem)
            or re.search("论述|论证|议题表达|辨析|材料分析", task)):
        counts = re.findall(r"(\d{2,4})\s*(?:个汉字|字)(?!母)", unicodedata.normalize("NFKC", stem))
        if counts:
            rows = min(80, max(4, math.ceil(max(map(int, counts))/21)+2))
        if re.search("论述|论证|议题表达|辨析", task):
            rows = max(rows, 6)
        return "lines", rows, []
    return kind, rows, []
