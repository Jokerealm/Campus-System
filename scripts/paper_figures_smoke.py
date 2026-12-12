"""Check printed construction diagrams for the local math and physics bank."""
from collections import Counter
from pathlib import Path
import sys

from PIL import ImageChops

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT)]
from app import paper_figures as figures  # noqa: E402
from app.curriculum_data import load_catalog  # noqa: E402

GEOMETRY = {
    "圆与几何证明", "相似三角形", "全等三角形", "直角三角形与测量", "轴对称与坐标",
    "立体几何", "解析几何", "平面向量", "空间向量",
}


def check():
    questions = load_catalog()["questions"]
    covered = Counter()
    for q in questions:
        key = q["id"]
        geometry = q["course_id"].endswith("-math") and q["topic"] in GEOMETRY
        if geometry or q["question_type"] == "作图题" or key in {
            "senior-math-05", "senior-math-06", "senior-math-demo-27", "senior-math-figure-chord",
        }:
            assert figures.available(q), key
        if not figures.available(q):
            continue
        covered[q["course_id"]] += 1
        for width, height in ((440, 300), (600, 400), (800, 535)):
            rendered = figures.draw(q, width, height)
            assert rendered.mode == "RGB" and rendered.size == (width, height)
            gray = rendered.convert("L")
            bbox = ImageChops.invert(gray).getbbox()
            assert bbox, key
            x1, y1, x2, y2 = bbox
            assert 0 < x1 < x2 < width and 0 < y1 < y2 < height, (key, bbox)
            assert max((x2-x1)/width, (y2-y1)/height) > .7, (key, bbox)
            assert gray.getextrema()[0] < 110, key
            if width == 600:
                # Rendering a student sheet must be independent of the answer key.
                altered = {**q, "answer": "test", "analysis": "test"}
                assert not ImageChops.difference(rendered, figures.draw(altered, width, height)).getbbox(), key
    assert not figures.available({"id": "unrelated", "topic": "圆与几何证明"})
    assert covered["junior-math"] >= 23 and covered["senior-math"] >= 21
    assert covered["junior-physics"] >= 5
    print(f"Checked {sum(covered.values())} construction diagrams at three print sizes: {dict(covered)}")


if __name__ == "__main__":
    check()
