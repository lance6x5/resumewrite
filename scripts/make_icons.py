"""Generate the app icons in docs/icons/ (a cream page with two ink-blue lines on navy leather).

    python scripts/make_icons.py
"""
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "docs" / "icons"
TOP, BOTTOM = (31, 46, 75), (22, 34, 58)  # navy leather #1f2e4b -> #16223a
PAGE, FOLD, INK = (248, 243, 231), (225, 215, 191), (35, 63, 148)  # cream paper, its fold, fountain-pen blue


def gradient(size):
    img = Image.new("RGB", (size, size))
    d = ImageDraw.Draw(img)
    for y in range(size):  # diagonal-ish: blend by y, nudged by x below
        t = y / (size - 1)
        d.line([(0, y), (size, y)], fill=tuple(round(a + (b - a) * t) for a, b in zip(TOP, BOTTOM)))
    return img


def icon(size, maskable=False):
    s = size * 4  # draw large, then downscale for smooth edges
    bg = gradient(s).convert("RGBA")
    if maskable:  # full-bleed background; the platform applies its own mask, so keep the glyph in the inner 60%
        img, scale = bg, 0.6
    else:
        mask = Image.new("L", (s, s), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.22), fill=255)
        img = Image.new("RGBA", (s, s), (0, 0, 0, 0)); img.paste(bg, (0, 0), mask)
        scale = 0.78
    d = ImageDraw.Draw(img)
    g = s * scale                      # glyph box
    ox = oy = (s - g) / 2
    # page with a folded corner
    pw, ph = g * 0.56, g * 0.70
    px, py = ox + (g - pw) / 2, oy + (g - ph) / 2
    fold = pw * 0.28
    d.polygon([(px, py), (px + pw - fold, py), (px + pw, py + fold), (px + pw, py + ph), (px, py + ph)], fill=PAGE + (255,))
    d.polygon([(px + pw - fold, py), (px + pw, py + fold), (px + pw - fold, py + fold)], fill=FOLD + (255,))
    # two text lines in pen blue
    lw = max(2, int(pw * 0.09))
    for i, frac in enumerate((0.62, 0.45)):
        y = py + ph * (0.52 + i * 0.17)
        d.rounded_rectangle([px + pw * 0.18, y, px + pw * (0.18 + frac), y + lw], radius=lw // 2, fill=INK + (255,))
    return img.resize((size, size), Image.LANCZOS)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for size in (192, 512):
        icon(size).save(OUT / f"icon-{size}.png", optimize=True)
    icon(512, maskable=True).save(OUT / "icon-maskable-512.png", optimize=True)
    icon(180, maskable=True).convert("RGB").save(OUT / "apple-touch-icon.png", optimize=True)  # iOS rounds it itself
    for p in sorted(OUT.glob("*.png")):
        print(p.name, p.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
