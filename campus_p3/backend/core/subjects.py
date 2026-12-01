"""Shared subject identifiers for exam imports, notebooks and curriculum lookups."""
import json
from pathlib import Path

SUBJECT_NAMES = {item["code"]: item["name"] for item in
                 json.loads(Path(__file__).with_name("subjects.json").read_text(encoding="utf-8"))}
