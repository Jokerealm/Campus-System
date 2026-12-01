"""School-wide choices and labels for stored learning records."""
import json
from pathlib import Path

_subjects = json.loads(Path(__file__).with_name("subjects.json").read_text(encoding="utf-8"))
SUBJECT_NAMES = {s["code"]: s["name"] for s in _subjects if not s.get("archived")}
_subject_labels = {s["code"]: s["name"] for s in _subjects}
_codes = {key: s["code"] for s in _subjects for key in (s["code"], s["name"], *s.get("aliases", []))}

_grades = json.loads(Path(__file__).with_name("grades.json").read_text(encoding="utf-8"))
GRADE_NAMES = {code: labels[0] for code, labels in _grades.items()}
_grade_codes = {label: code for code, labels in _grades.items() for label in (code, *labels, code + "年级")}
_stages = {"junior_high": "初中", "senior_high": "高中"}


def normalize_subject(value):
    key = str(value or "").strip()
    return _codes.get(key, key)


def subject_name(value):
    return _subject_labels.get(normalize_subject(value), str(value or ""))


def normalize_grade(value):
    key = "".join(str(value or "").split())
    return _grade_codes.get(key, "")


def grade_name(value):
    key = str(value or "").strip()
    return GRADE_NAMES.get(normalize_grade(key), _stages.get(key, key + " 年级" if key.isdigit() else key))
