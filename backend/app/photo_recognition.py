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

import httpx

from app.knowledge_tagger import tag_knowledge_questions

MAX_PHOTO_BYTES = 10 * 1024 * 1024


def recognize_photo(payload: dict) -> dict:
    file = payload["file"]
    # Only the configured P3 store can supply an image to a worker.
    base = os.environ.get("CAMPUS_P3_BASE_URL", "").rstrip("/")
    prefix = base + "/api/student/v1/wrong-question-files/"
    uri = file["storage_uri"]
    if not base or not uri.startswith(prefix) or not re.fullmatch(r"[\w:%.-]+", uri[len(prefix):]):
        raise ValueError("无法读取错题原图")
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
        stem = read_photo_text(photo)
    if not stem:
        raise ValueError("未能辨认题目文字，请对照原图补录。")

    tags = tag_knowledge_questions({
        "questions": [{"question_no": "1", "stem_text": stem}],
        "candidate_limit": 3,
    })["items"][0]["candidates"] if payload.get("options", {}).get("subject", "math") == "math" else []
    return {
        "student_id": payload["student_id"],
        "question": {
            "stem_text": stem,
            "stem_html": "<p>" + html.escape(stem).replace("\n", "<br>") + "</p>",
            "needs_review": True,
        },
        "knowledge_candidates": [item for item in tags if item.get("evidence")],
    }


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
    return re.sub(r"(?<=[\u3400-\u9fff]) +(?=[\u3400-\u9fff])", "", result.stdout.strip())[:30000]
