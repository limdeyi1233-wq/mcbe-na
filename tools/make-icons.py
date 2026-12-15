"""Draws the two pack icons (256x256 PNG). Run: python3 tools/make-icons.py (needs Pillow)."""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SIZE = 256


def gradient(top, bottom):
    img = Image.new("RGB", (SIZE, SIZE))
    draw = ImageDraw.Draw(img)
    for y in range(SIZE):
        t = y / (SIZE - 1)
        draw.line([(0, y), (SIZE, y)], fill=tuple(round(a + (b - a) * t) for a, b in zip(top, bottom)))
    return img


def icon(top, bottom, accent, path):
    base = gradient(top, bottom).convert("RGBA")
    mask = Image.new("L", (SIZE, SIZE), 0)
    ImageDraw.Draw(mask).rounded_rectangle([8, 8, SIZE - 8, SIZE - 8], radius=44, fill=255)
    out = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    out.paste(base, (0, 0), mask)

    # Speed rings.
    rings = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    rd = ImageDraw.Draw(rings)
    for i, r in enumerate((92, 72)):
        rd.arc([128 - r, 128 - r, 128 + r, 128 + r], start=200, end=340 if i == 0 else 320, fill=accent + (150,), width=10)
    out.alpha_composite(rings)

    # Lightning bolt with a soft shadow.
    bolt = [(146, 34), (78, 140), (122, 140), (104, 222), (178, 108), (132, 108), (158, 34)]
    shadow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).polygon([(x + 6, y + 8) for x, y in bolt], fill=(0, 0, 0, 120))
    out.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(6)))
    layer = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    ImageDraw.Draw(layer).polygon(bolt, fill=(255, 255, 255, 255))
    out.alpha_composite(layer)
    out.save(path, optimize=True)


icon((22, 160, 133), (12, 52, 61), (120, 255, 200), ROOT / "packs/behavior_pack/pack_icon.png")
icon((52, 120, 220), (28, 24, 70), (150, 200, 255), ROOT / "packs/resource_pack/pack_icon.png")
print("icons written")
