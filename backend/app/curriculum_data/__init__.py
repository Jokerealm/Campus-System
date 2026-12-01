"""Curriculum-aligned original practice and the official sources used to design it."""

import json
from collections import defaultdict
from functools import lru_cache
from pathlib import Path

_DATA = Path(__file__).parent


@lru_cache(maxsize=1)
def load_catalog() -> dict:
    """Read the bundled, offline catalogue. Callers must treat it as read-only."""
    sources = json.loads((_DATA / "sources.json").read_text(encoding="utf-8"))
    source_ids = {item["id"] for item in sources}
    courses = []
    questions = []
    seen = set()
    extras = defaultdict(list)
    for path in sorted(_DATA.glob("extras-*.json")):
        for item in json.loads(path.read_text(encoding="utf-8")):
            extras[item["course_id"]].append(item)
    for path in sorted(_DATA.glob("courses-*.json")):
        for course in json.loads(path.read_text(encoding="utf-8")):
            course_id = course["id"]
            if course_id in seen or not source_ids.issuperset(course["source_ids"]):
                raise ValueError(f"Duplicate course or missing source: {course_id}")
            seen.add(course_id)
            items = course.pop("questions") + extras.pop(course_id, [])
            if not items:
                raise ValueError(f"Empty course: {course_id}")
            for item in items:
                if item["id"] in seen:
                    raise ValueError(f"Duplicate question: {item['id']}")
                seen.add(item["id"])
                item.setdefault("options", [])
                if not all(item[field].strip() for field in ("topic", "question_type", "stem", "answer", "analysis")) or item["points"] <= 0:
                    raise ValueError(f"Incomplete question: {item['id']}")
                if item["options"]:
                    labels = {option.split(". ", 1)[0] for option in item["options"]}
                    multiple = item["question_type"] in {"多项选择", "多项选择题", "不定项选择", "不定项选择题"}
                    keys = item["answer"].split("、") if multiple else [item["answer"]]
                    if len(keys) != len(set(keys)) or not labels.issuperset(keys):
                        raise ValueError(f"Invalid answer key: {item['id']}")
                item.update(course_id=course_id, source_ids=course["source_ids"], origin="原创练习")
                questions.append(item)
            course["topics"] = list(dict.fromkeys(item["topic"] for item in items))
            course["question_types"] = list(dict.fromkeys(item["question_type"] for item in items))
            courses.append(course)
    if extras:
        raise ValueError(f"Unknown courses in extra questions: {sorted(extras)}")
    return {"sources": sources, "courses": courses, "questions": questions}
