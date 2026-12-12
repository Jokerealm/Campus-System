"""Verify optional DOCX artwork candidates, metadata stripping and resource budgets."""
from base64 import b64decode
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import sys
from unittest.mock import patch
from zipfile import ZipFile, ZIP_DEFLATED

from docx import Document
from docx.oxml import OxmlElement
from PIL import Image, ImageDraw, PngImagePlugin

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT)]
from app import paper_import_figures as figures, paper_import_parser as parser  # noqa: E402


def bitmap(color, size=(120, 80), *, extra=""):
    data = BytesIO()
    image = Image.new("RGBA", size, color)
    ImageDraw.Draw(image).rectangle((0, 0, size[0]//4, size[1]//4), fill=(1, 2, 3, 0))
    info = PngImagePlugin.PngInfo()
    info.add_text("Private", extra)
    image.save(data, "PNG", pnginfo=info)
    return data.getvalue()


def save(doc):
    data = BytesIO()
    doc.save(data)
    return "导入.DOCX", data.getvalue()


def word(*pictures):
    doc = Document()
    for image in pictures:
        doc.add_picture(BytesIO(image))
    return save(doc)


def rewrite(source, replace):
    out = BytesIO()
    with ZipFile(BytesIO(source[1])) as src, ZipFile(out, "w", ZIP_DEFLATED) as dst:
        for name in src.namelist():
            data = src.read(name)
            dst.writestr(name, replace.get(name, lambda value: value)(data))
        dst.writestr("word/media/unused.png", bitmap("red"))
    return source[0], out.getvalue()


def decode(row):
    assert set(row) == {"source", "id", "png"}
    png = b64decode(row["png"], validate=True)
    assert len(png) <= figures.MAX_PNG and row["id"] == sha256(png).hexdigest()[:16]
    with Image.open(BytesIO(png)) as image:
        assert image.width <= 1100 and image.height <= 850
        assert image.format == "PNG" and image.mode == "RGB" and not image.info
        return image.copy()


def checks():
    body = Document()
    body.sections[0].header.paragraphs[0].add_run().add_picture(BytesIO(bitmap("orange")))
    body.sections[0].footer.paragraphs[0].add_run().add_picture(BytesIO(bitmap("purple")))
    body.add_picture(BytesIO(bitmap("blue", (1800, 1200), extra="private comment")))
    body.add_picture(BytesIO(bitmap("blue", (1800, 1200), extra="different comment")))
    body.add_paragraph("参考答案与解析")
    body.add_picture(BytesIO(bitmap("red")))
    card = Document()
    cell = card.add_table(rows=1, cols=1).cell(0, 0)
    cell.paragraphs[0].add_run().add_picture(BytesIO(bitmap("green")))
    files = {"paper": save(body), "card": save(card), "answers": word(bitmap("red"))}
    for name, data in files.values():
        parser.validate(name, data)
    rows = figures.candidates(files)
    assert rows == figures.candidates(files)
    assert [item["source"] for item in rows] == ["paper", "card"]
    paper, answer_card = map(decode, rows)
    assert paper.width == 1100 and paper.getpixel((0, 0)) == (255, 255, 255)
    assert paper.getpixel((550, 550)) == (0, 0, 255)
    assert answer_card.getpixel((60, 40)) == (0, 128, 0)
    assert not figures.candidates({"answers": files["paper"], "card": ("wrong.pdf", files["card"][1])})
    assert figures.candidates({**files, "paper": ("bad.docx", b"bad")}) == rows[1:]
    assert figures.candidates({"paper": files["card"], "card": files["card"]}) == [{**rows[1], "source": "paper"}]

    # Skip external, unreferenced and undecodable images; retain a valid sibling.
    pair = word(bitmap("red"), bitmap("green"))
    rels = "word/_rels/document.xml.rels"
    for changes in [{rels: lambda data: data.replace(b'Target="media/image1.png"',
                                                     b'TargetMode="External" Target="https://example.invalid/a.png"')},
                    {"word/media/image1.png": lambda _: b"corrupt"},
                    {rels: lambda data: data.replace(b"media/image1.png", b"../../image1.png")}]:
        assert figures.candidates({"card": rewrite(pair, changes)}) == rows[1:]

    # Cropped-out pixels must not reappear in the teacher preview.
    cropped = Document()
    shape = cropped.add_picture(BytesIO(bitmap("blue")))
    rect = OxmlElement("a:srcRect")
    rect.set("l", "50000")
    shape._inline.graphic.graphicData.pic.blipFill.append(rect)
    result = decode(figures.candidates({"paper": save(cropped)})[0])
    assert result.size == (60, 80) and result.getpixel((0, 0)) == (0, 0, 255)

    with patch.object(figures, "MAX_TOTAL", 1):
        assert not figures.candidates(files)
    with patch.object(figures, "MAX_PIXELS", 500):
        assert not figures.candidates(files)
    many = word(*(bitmap((n, 20, 40)) for n in range(figures.MAX_FIGURES+5)))
    assert len(figures.candidates({"paper": many})) == figures.MAX_FIGURES

    for f in (ROOT/"examples"/"demo_inputs").glob("*.docx"):
        candidates = figures.candidates({"paper": (f.name, f.read_bytes())})
        assert 0 < len(candidates) <= figures.MAX_FIGURES
        assert len({row["id"] for row in candidates}) == len(candidates)
        assert sum(len(b64decode(row["png"])) for row in candidates) <= figures.MAX_TOTAL
        for row in candidates:
            decode(row)
        print(f.name, len(candidates))


if __name__ == "__main__":
    checks()
    print("DOCX body-only previews, explicit key exclusion, deduplication and budgets verified.")
