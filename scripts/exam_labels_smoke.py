"""Render real cut-out labels, simulate scanning and distinguish foreign code types."""
from io import BytesIO
from pathlib import Path
import sys
from unittest.mock import patch

import numpy as np
from PIL import Image
from reportlab.graphics.barcode.code128 import Code128
import zxingcpp

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT/"backend"), str(ROOT), str(ROOT/"scripts")]
from app import exam_labels as labels, paper_layout, scan_grading  # noqa: E402
from scan_grading_smoke import phone_photo  # noqa: E402

PAPER = {"title": "八年级数学期中练习", "items": [{"question_type": "解答题", "answer": "12", "points": 4}]}
ROOM = {"name": "八年级（6）班", "id": "class6"}


def rendered(group):
    pdf = labels.pdf(PAPER, ROOM, group)
    assert pdf.startswith(b"%PDF-")
    return [p.resize((1654, 2339), Image.Resampling.LANCZOS) for p in scan_grading._pages(pdf, 3)]


def other(value, kind):
    barcode = zxingcpp.create_barcode(value, kind)
    return Image.fromarray(np.asarray(zxingcpp.write_barcode_to_image(barcode, scale=3))).convert("RGB")


def test_individual_resampling():
    # Unlike resizing a whole A4 page, independent cutouts do not share a
    # sampling origin. Column 2 used to lose a narrow space between two bars.
    codes = ["711714963805511728", "716237946630133325", "715117617989604421",
             "711733076350156131", "715117617989604421", "716237946630133325"]
    students = [{"name": "同名学生", "student_id": f"s{i+1}", "code": code}
                for i, code in enumerate(codes)]
    for legacy in (True, False):
        with patch.object(labels, "_VectorCode128", Code128 if legacy else labels._VectorCode128):
            data = labels.pdf(PAPER, ROOM, students)
        page = next(scan_grading._pages(data, 1))
        for i, code in enumerate(codes):
            cutout = page.crop(labels.label_box(page.size, i))
            resized = cutout.resize((512, 197), Image.Resampling.LANCZOS)
            assert labels.read(resized) == {code}, (legacy, i)
            if not legacy:
                assert labels.read(resized, quick=True) == {code}, i


def main():
    test_individual_resampling()
    examples = ["林墨", "欧阳明远", "阿卜杜热合曼·阿不都热依木", "林墨"]
    group = [{"name": examples[i % 4], "student_id": f"2026-0102-{i+1:03d}",
              "code": f"71{(i*19267349452743+18342576)%10**16:016d}"} for i in range(31)]
    group[2]["student_id"] = "very-long-identifier-"*3+"0501"
    group[3]["code"] = "711234567890123456"
    first, last = rendered(group)
    assert labels.label_box(first.size) == (59, 228, 571, 425)
    assert labels.read(first) == {q["code"] for q in group[:30]}
    assert labels.read(last) == {group[30]["code"]}
    for i, label in enumerate(group[:30]):
        box = labels.label_box(first.size, i)
        assert abs((box[2]-box[0])*210/first.width-65) < .15
        assert abs((box[3]-box[1])*297/first.height-25) < .15
        assert labels.read(first, box) == {label["code"]}
    one, = rendered(group[3:4])
    code = group[3]["code"]
    assert labels.read(one) == {code}
    assert not labels.read(one, labels.label_box(one.size, 1))
    assert not labels.read(one, (-50, 0, -1, 20))
    assert not labels.read(one, (300, 200, 300, 205))

    # Localize to one frame. A second visible Code 128 must be reported in full-page mode.
    foreign = other("external-1042", zxingcpp.BarcodeFormat.Code128)
    qr = other("711111111111111111", zxingcpp.BarcodeFormat.QRCode)
    one.paste(foreign, (65, 550))
    one.paste(qr, (65, 880))
    assert labels.read(one) == {code, "external-1042"}
    assert labels.read(one, labels.label_box(one.size)) == {code}
    assert not labels.read(qr)
    with patch.object(labels, "_decode", wraps=labels._decode) as decode:
        assert labels.read(foreign, quick=True) == {"external-1042"}
        assert decode.call_count == 1 and decode.call_args.args[0].size == foreign.size
        assert not labels.read(qr, quick=True) and decode.call_count == 2

    sticker = first.crop(labels.label_box(first.size, 3))
    for angle, ratio in [(4, .5), (-8, .58), (16, .67), (-20, .8), (90, .6), (180, .55)]:
        downsized = sticker.resize((round(sticker.width*ratio), round(sticker.height*ratio)),
                                    Image.Resampling.LANCZOS)
        camera = downsized.rotate(angle, Image.Resampling.BICUBIC, expand=True, fillcolor="white")
        jpeg = BytesIO()
        camera.save(jpeg, "JPEG", quality=78)
        with Image.open(jpeg) as image:
            assert labels.read(image) == {code}, (angle, ratio)

    layout = paper_layout.defaults(PAPER)
    layout["barcode"] = True
    pages = paper_layout.plan(PAPER, layout)
    frame = paper_layout.barcode_box(pages[0])
    page = paper_layout.render(PAPER, layout, "abcd0123456789ef", pages, 0)
    assert frame and not labels.read(page, frame)
    for index in (0, 2, 3, 11, 27):
        label = first.crop(labels.label_box(first.size, index))
        printout = page.copy()
        printout.paste(label, ((frame[0]+frame[2]-label.width)//2, (frame[1]+frame[3]-label.height)//2))
        raw = phone_photo(printout)
        with Image.open(BytesIO(raw)) as camera:
            version, leaf, rectified = paper_layout.identify(camera)
        assert (version, leaf) == ("abcd0123456789ef", 0)
        assert labels.read(rectified, frame) == {group[index]["code"]}, index

    for bad in ("", "1"*18, "71"+"1"*15, "71"+"1"*17, "71"+"A"*16):
        try:
            labels.pdf(PAPER, ROOM, [{**group[0], "code": bad}])
        except ValueError:
            pass
        else:
            raise AssertionError("Invalid Code 128 value accepted")
    print("A4 student labels, reprints, crops, foreign Codes 128, tilt and camera scans verified.")


if __name__ == "__main__":
    main()
