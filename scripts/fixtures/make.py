"""Generate synthetic test images (no personal photos: the repo is public).

Usage: python3 scripts/fixtures/make.py   (needs: pip install pillow pillow-heif piexif)
"""
from pathlib import Path

import piexif
import pillow_heif
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parents[2] / "tests" / "fixtures"
OUT.mkdir(parents=True, exist_ok=True)


def scene(w: int, h: int) -> Image.Image:
    """Gradient with a red block in the top-left corner, so rotation is detectable."""
    img = Image.new("RGB", (w, h))
    px = img.load()
    for y in range(0, h, 4):
        for x in range(0, w, 4):
            c = (x * 255 // w, y * 255 // h, 128)
            for dy in range(4):
                for dx in range(4):
                    if x + dx < w and y + dy < h:
                        px[x + dx, y + dy] = c
    ImageDraw.Draw(img).rectangle([0, 0, w // 4, h // 4], fill=(255, 0, 0))
    return img


def exif_bytes(orientation: int) -> bytes:
    return piexif.dump({
        "0th": {piexif.ImageIFD.Orientation: orientation},
        "Exif": {
            piexif.ExifIFD.DateTimeOriginal: b"2024:03:10 14:23:45",
            piexif.ExifIFD.OffsetTimeOriginal: b"+07:00",
        },
        "GPS": {
            piexif.GPSIFD.GPSLatitudeRef: b"N",
            piexif.GPSIFD.GPSLatitude: ((13, 1), (45, 1), (0, 1)),
            piexif.GPSIFD.GPSLongitudeRef: b"E",
            piexif.GPSIFD.GPSLongitude: ((100, 1), (30, 1), (0, 1)),
        },
    })


big = scene(4032, 3024)
# Orientation 6: stored landscape, displayed portrait (rotate 90 degrees clockwise).
big.save(OUT / "gps-rotated.jpg", quality=85, exif=exif_bytes(6))
scene(1200, 900).save(OUT / "plain.png")

heif = pillow_heif.from_pillow(scene(2016, 1512))
heif.info["exif"] = exif_bytes(1)
heif.save(OUT / "gps.heic", quality=80)
data = (OUT / "gps.heic").read_bytes()
(OUT / "truncated.heic").write_bytes(data[: len(data) // 2])
(OUT / "not-an-image.jpg").write_bytes(b"this is not a jpeg" * 100)

for f in sorted(OUT.iterdir()):
    print(f.name, f.stat().st_size)
