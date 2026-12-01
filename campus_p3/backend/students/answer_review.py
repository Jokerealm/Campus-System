from fractions import Fraction
from html.parser import HTMLParser
import re


class ReferenceText(HTMLParser):
    """Keep line breaks and math exponents in plain-text answer feedback."""

    def __init__(self):
        super().__init__()
        self.parts = []

    def handle_starttag(self, tag, attrs):
        self.parts.append({"br": "\n", "p": "\n", "sup": "^(", "sub": "_("}.get(tag, ""))

    def handle_endtag(self, tag):
        if tag in {"sup", "sub"}:
            self.parts.append(")")

    def handle_data(self, data):
        self.parts.append(data)


def reference_text(value):
    parser = ReferenceText()
    parser.feed(value or "")
    parser.close()
    return "".join(parser.parts).strip()


def compare_answer(question_type, reference, answer):
    """Return None when a student's reasoning or equivalent expression needs review."""
    expected = reference.strip().rstrip("。").strip()
    given = answer.strip().rstrip("。").strip()
    if not expected or not given:
        return None
    if "选择" in question_type or "单选" in question_type or question_type in {"choice", "single_choice"}:
        if re.fullmatch(r"[A-H]", expected.upper()) and re.fullmatch(r"[A-H]", given.upper()):
            return expected.upper() == given.upper()
    if question_type not in {"blank", "fill_blank", "填空", "填空题", "计算题"}:
        return None
    if expected in {"略", "详见解析", "见解析", "答案略"}:
        return None
    if expected == given:
        return True
    scalar = r"(?:(?P<variable>[A-Za-z])\s*=\s*)?(?P<number>[+-]?(?:\d+(?:\.\d+)?|\.\d+|\d+/\d+))"
    correct, submitted = re.fullmatch(scalar, expected), re.fullmatch(scalar, given)
    if correct and submitted and (not submitted["variable"] or submitted["variable"] == correct["variable"]):
        try:
            return Fraction(correct["number"]) == Fraction(submitted["number"])
        except (ValueError, ZeroDivisionError):
            pass
    return None
