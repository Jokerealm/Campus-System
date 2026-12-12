"""Optional teacher-selected DOCX artwork. Never infer a question or print an image here."""
from __future__ import annotations

from base64 import b64encode
from dataclasses import dataclass
from hashlib import sha256
from io import BytesIO
from pathlib import Path, PurePosixPath
from urllib.parse import unquote
from zipfile import ZipFile

from PIL import Image, ImageOps

from campus_p2.p1_input.word_cutter import NS, REL_NS

MAX_FIGURES = 32
MAX_PNG = 512 * 1024
MAX_TOTAL = 4 * 1024**2
MAX_PIXELS = 12_000_000
_MAX_INPUT = 6 * 1024**2
_BLIP = "{" + NS["a"] + "}blip"
_VML = "{" + NS["v"] + "}imagedata"
_REL = "{" + NS["r"] + "}"
_W = "{" + NS["w"] + "}"
_FORMATS = ("PNG", "JPEG", "WEBP", "BMP", "GIF")


@dataclass
class _Budget:
    png: int
    pixels: int = 48_000_000
    raw: int = 32 * 1024**2
    attempts: int = 128


def _relationships(archive):
    from app.paper_import_parser import _xml

    name = "word/_rels/document.xml.rels"
    if archive.getinfo(name).file_size > 1_000_000:
        return {}
    images = {}
    for rel in _xml(archive.read(name)).iter("{" + REL_NS + "}Relationship"):
        if rel.get("Type") != NS["r"]+"/image" or rel.get("TargetMode", "Internal") != "Internal":
            continue
        target = unquote(rel.get("Target", ""))
        if target.startswith("//") or any(c in target for c in ("\\", ":", "#", "?", "\x00")):
            continue
        # Office uses word/media. Some test publishers use package-root /media.
        path = PurePosixPath(target[1:] if target.startswith("/") else "word/"+target)
        if ".." in path.parts or path.parent.as_posix() not in {"word/media", "media"}:
            continue
        if rel.get("Id"):
            images[rel.get("Id")] = path.as_posix()
    return images


def _placements(body, relationships):
    from app.paper_import_parser import _KEY_HEAD

    seen = set()
    for block in body:
        if block.tag == _W+"p":
            heading = "".join(t.text or "" for t in block.iter(_W+"t")).strip()
            if _KEY_HEAD.fullmatch(heading):
                break
        for node in block.iter(_BLIP, _VML):
            rid = node.get(_REL + ("embed" if node.tag == _BLIP else "id"))
            name = relationships.get(rid)
            if not name or node.get(_REL+"link"):
                continue
            # Only visible body drawings, never an OLE object's preview or a hidden run.
            if any(a.tag == _W+"object" or (a.tag == _W+"r" and
                    a.find("w:rPr/w:vanish", NS) is not None) for a in node.iterancestors()):
                continue
            if node.tag == _VML and any(k.startswith("crop") for k in node.attrib):
                continue
            # An embedded bitmap can contain material the author cropped out.
            rect = node.getparent().find("a:srcRect", NS) if node.tag == _BLIP else None
            edges = tuple(rect.get(k, "0") if rect is not None else "0" for k in "ltrb")
            if (name, edges) not in seen:
                seen.add((name, edges))
                yield name, edges


def _thumbnail(data, edges, budget):
    with Image.open(BytesIO(data), formats=_FORMATS) as original:
        pixels = original.width * original.height
        if pixels > min(MAX_PIXELS, budget.pixels) or max(original.size) > 12_000:
            return None
        budget.pixels -= pixels
        if getattr(original, "is_animated", False):
            return None
        src = ImageOps.exif_transpose(original)
        if any(x != "0" for x in edges):
            left, top, right, bottom = (int(x)/100000 for x in edges)
            if min(left, top, right, bottom) < 0 or left+right >= 1 or top+bottom >= 1:
                return None
            src = src.crop((round(src.width*left), round(src.height*top),
                            round(src.width*(1-right)), round(src.height*(1-bottom))))
        if min(src.size) < 8:
            return None
        src.thumbnail((1100, 850), Image.Resampling.LANCZOS)
        # New pixels on white remove transparent content, comments, profiles and EXIF.
        rgba = src.convert("RGBA")
        image = Image.new("RGB", rgba.size, "white")
        image.paste(rgba, mask=rgba.getchannel("A"))
    for _ in range(5):
        stream = BytesIO()
        image.save(stream, format="PNG", compress_level=3)
        png = stream.getvalue()
        if len(png) <= MAX_PNG:
            return png
        image.thumbnail((max(1, image.width*2//3), max(1, image.height*2//3)), Image.Resampling.LANCZOS)
    return None


def _extract(raw, budget):
    from app.paper_import_parser import _word, MAX_BYTES

    if not raw or len(raw) > MAX_BYTES:
        return
    body, _ = _word(raw)
    with ZipFile(BytesIO(raw)) as archive:
        for name, edges in _placements(body, _relationships(archive)):
            if budget.attempts <= 0 or min(budget.raw, budget.pixels, budget.png) <= 0:
                break
            budget.attempts -= 1
            try:
                size = archive.getinfo(name).file_size
                if not 0 < size <= min(_MAX_INPUT, budget.raw):
                    continue
                budget.raw -= size
                png = _thumbnail(archive.read(name), edges, budget)
            except Exception:
                # A single unsupported image must not suppress other candidates.
                continue
            if png and len(png) <= budget.png:
                yield png


def candidates(files: dict[str, tuple[str, bytes]]) -> list[dict]:
    """Return safe, deduplicated previews from already validated paper and card slots."""
    budget, seen, result = _Budget(png=MAX_TOTAL), set(), []
    for slot in ("paper", "card"):
        if slot not in files:
            continue
        try:
            name, raw = files[slot]
            if Path(name).suffix.lower() != ".docx":
                continue
            for png in _extract(raw, budget):
                key = sha256(png).hexdigest()[:16]
                if key in seen:
                    continue
                seen.add(key)
                budget.png -= len(png)
                result.append({"id": key, "source": slot, "png": b64encode(png).decode("ascii")})
                if len(result) == MAX_FIGURES:
                    return result
        except Exception:
            # Candidates are optional. Main file validation is the importer's job.
            continue
    return result
