"""Extract text from the original upload before proposing notebook tags."""
from __future__ import annotations

import hashlib
import html
import os
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

import httpx
from PIL import Image, ImageOps

from app.knowledge_tagger import tag_knowledge_questions

MAX_PHOTO_BYTES = 10 * 1024 * 1024
EXPLICIT_MATH_TOPICS = ("勾股定理", "三角形内角和", "三角形三边关系", "三角形全等", "相似三角形", "圆周角定理",
                       "二次函数", "一次函数", "一元二次方程", "一元一次方程", "等差数列", "等比数列")


def recognize_photo(payload: dict) -> dict:
    file = payload["file"]
    # Only the configured P3 store can supply an image to a worker.
    base = os.environ.get("CAMPUS_P3_BASE_URL", "").rstrip("/")
    path = urlsplit(file["storage_uri"]).path
    if not base or not re.fullmatch(r"/api/student/v1/wrong-question-files/[\w:%.-]+", path):
        raise ValueError("无法读取错题原图")
    uri = base + path
    size = int(file.get("size_bytes", 0))
    suffix = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"}.get(file.get("mime_type"))
    if not suffix or not 0 < size <= MAX_PHOTO_BYTES:
        raise ValueError("不支持的错题照片")
    with TemporaryDirectory() as tmp:
        photo = Path(tmp) / ("question" + suffix)
        content = bytearray()
        with httpx.stream("GET", uri, timeout=10, follow_redirects=False) as response:
            response.raise_for_status()
            for chunk in response.iter_bytes(65536):
                content.extend(chunk)
                if len(content) > size:
                    raise ValueError("原图大小不一致")
        if len(content) != size or hashlib.sha256(content).hexdigest() != file.get("sha256"):
            raise ValueError("错题原图校验失败")
        photo.write_bytes(content)
        # Phone cameras can exceed the OS recognizer's bitmap limit and store rotation only in EXIF.
        # Adapt the recognizer's copy while P3 retains the original bytes for the notebook.
        with Image.open(photo) as source:
            if max(source.size) > 2400 or source.getexif().get(274, 1) != 1:
                upright = ImageOps.exif_transpose(source)
                upright.thumbnail((2400, 2400), Image.Resampling.LANCZOS)
                photo = Path(tmp) / "recognition.png"
                upright.convert("RGB").save(photo)
        transcript = read_photo_text(photo)
    entries = photo_entries(transcript, payload.get("options", {}).get("subject", "math"))
    return {"student_id": payload["student_id"], **entries[0], "additional_questions": entries[1:]}


def photo_entries(transcript: str, subject: str) -> list[dict]:
    # Top-level consecutive question numbers only. Parenthesized subparts stay with their stem.
    markers = list(re.finditer(
        r"(?m)^[ \t]*(?:第[ \t]*(\d{1,3})[ \t]*题[：:.、．]?|(\d{1,3})[ \t]*[.．、](?!\d))[ \t]*",
        transcript,
    ))
    numbers = [int(m[1] or m[2]) for m in markers]
    consecutive = len(numbers) > 1 and all(b == a + 1 for a, b in zip(numbers, numbers[1:]))
    if consecutive and markers[0][2] and re.search(r"(?:解析|解题思路|参考答案|答案)[】:：]", transcript[:markers[0].start()]):
        consecutive = False
    blocks = [transcript]
    if consecutive:
        common = transcript[:markers[0].start()].strip()
        boundaries = [*(m.start() for m in markers), len(transcript)]
        blocks = ["\n".join(filter(None, (common, transcript[start:end].strip())))
                  for start, end in zip(boundaries, boundaries[1:])]
    inline_numbers = re.findall(r"第\s*(?:[一二三四五六七八九十百]+|\d{1,3})\s*题", transcript)
    other_markers = re.findall(r"(?m)^\s*(?:[一二三四五六七八九十]+[、．.]|\d{1,3}[）)])", transcript)
    split_uncertain = not consecutive and (len(markers) > 1 or len(inline_numbers) > 1 or len(other_markers) > 1)
    entries = []
    for index, block in enumerate(blocks):
        stem, answer, analysis = split_photo_text(block)
        if not stem:
            stem, answer, analysis = block.strip(), "", ""
        if not stem:
            raise ValueError("未能辨认题目文字")
        warning = ""
        check_split = split_uncertain
        if check_split:
            warning = "同页编号的分题位置不明确，已保留全文，请对照原图核对。"
        if consecutive and (answer or analysis) and re.search(r"(?:^|\s)\d+[.．、]", answer + "\n" + analysis):
            # A joint answer key cannot be attributed to a single question.
            stem, answer, analysis = block.strip(), "", ""
            warning = "同页答案可能对应多题，请对照原图核对。"
            check_split = True
        if not warning and re.search(r"(?<=\d) +(?=\d)", block):
            warning = "识别文字中有间隔的数字，请以原图的数字和符号为准。"
        entries.append({"question": {
            "stem_text": stem, "stem_html": "<p>" + html.escape(stem).replace("\n", "<br>") + "</p>",
            "answer_text": answer, "analysis_text": analysis, "transcription_source": "ocr",
            "photo_part": index + 1, "photo_parts": len(blocks), "review_note": warning,
            "needs_review": True, "check_split": check_split,
        }, "knowledge_candidates": []})
    if subject == "math":
        questions = [{"question_no": str(i), "stem_text": entry["question"]["stem_text"]} for i, entry in enumerate(entries)]
        tagged = tag_knowledge_questions({"questions": questions, "candidate_limit": 3})["items"]
        for entry, tags in zip(entries, tagged):
            question = entry["question"]
            text = question["stem_text"]
            explicit = [topic for topic in EXPLICIT_MATH_TOPICS if topic in text]
            names = [item for item in tags["candidates"] if item["knowledge_point_name"] in text]
            # A broad match such as 三角形 does not identify 三角形全等 or 三角形三边关系.
            if len(explicit) == 1:
                question["topic"] = explicit[0]
                names = [item for item in names if item["knowledge_point_name"] == explicit[0]]
            entry["knowledge_candidates"] = names
    for entry in entries:
        question = entry["question"]
        kinds = re.findall(r"多选题|填空题|选择题|证明题|解答题|判断题|计算题", question["stem_text"])
        if len(set(kinds)) == 1:
            question["question_type"] = kinds[0]
    return entries


def split_photo_text(transcript: str) -> tuple[str, str, str]:
    sections = {"stem": [], "answer": [], "analysis": []}
    current = "stem"
    for line in transcript.splitlines():
        label = re.match(r"^\s*(?:【(参考答案|正确答案|答案|解析|解题思路|答案解析)】\s*[:：]?|(参考答案|正确答案|答案|解析|解题思路|答案解析)\s*[:：])\s*(.*)$", line)
        if label:
            current = "answer" if (label[1] or label[2]) in {"参考答案", "正确答案", "答案"} else "analysis"
            line = label[3]
        sections[current].append(line)
    return tuple("\n".join(sections[key]).strip() for key in ("stem", "answer", "analysis"))


def read_photo_text(photo: Path) -> str:
    if os.name == "nt":
        command = ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
                   "-File", str(Path(__file__).with_name("recognize_photo.ps1")), str(photo)]
    elif shutil.which("tesseract"):
        languages = subprocess.run(["tesseract", "--list-langs"], capture_output=True, text=True, timeout=10).stdout.splitlines()
        selected = [lang for lang in ("chi_sim", "eng") if lang in languages]
        command = ["tesseract", str(photo), "stdout"] + (["-l", "+".join(selected)] if selected else [])
    else:
        return ""
    result = subprocess.run(command, capture_output=True, encoding="utf-8", errors="replace", timeout=45)
    if result.returncode:
        return ""
    # The Windows Chinese recognizer separates individual Han characters.
    return re.sub(r"(?<=[\u3400-\u9fff]) +(?=[\u3400-\u9fff])", "", result.stdout.strip())
