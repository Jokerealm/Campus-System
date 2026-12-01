"""Retrieve similar published mathematics questions using the photo's transcription."""
from difflib import SequenceMatcher
from functools import lru_cache
import re
import unicodedata

from app.coach_variants import bank


def _plain(stem):
    stem = re.sub(r"^\s*(?:第\s*\d+\s*题|\d+\s*[.、．])\s*", "", stem)
    normalized = unicodedata.normalize("NFKC", stem).lower()
    return re.sub(r"[\s，,。；;：:？?]", "", normalized)[:1600]


def _trigrams(text):
    return {text[i:i+3] for i in range(len(text)-2)}


@lru_cache(maxsize=1)
def _index():
    index = []
    for _, kind, entry in bank():
        stem = _plain(entry["stem"])
        if len(stem) >= 8:
            index.append((stem, _trigrams(stem), kind, entry))
    return index


def matches(context):
    if context["subject"] != "math":
        return []
    stem = _plain(context["stem"])
    if len(stem) < 8:
        return []
    grams = _trigrams(stem)
    candidates = []
    for text, target, kind, entry in _index():
        overlap = len(grams & target)
        if overlap >= 5:
            score = 2 * overlap / (len(grams) + len(target))
            if score >= 0.23:
                candidates.append((score, text, kind, entry))
    ranked = []
    for _, text, kind, entry in sorted(candidates, key=lambda c: c[0], reverse=True)[:15]:
        similarity = SequenceMatcher(None, stem, text, autojunk=False).ratio()
        if similarity >= 0.65 or (len(stem) >= 18 and stem in text):
            ranked.append((similarity, {"source": entry["source"], "question_type": kind,
                "stem": entry["stem"], "answer": entry["answer"], "solution": entry["solution"],
                "images": (entry.get("diagram") or {}).get("images", [])}))
    return [item for _, item in sorted(ranked, key=lambda pair: pair[0], reverse=True)[:3]]
