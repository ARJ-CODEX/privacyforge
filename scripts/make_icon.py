#!/usr/bin/env python3
"""PrivacyForge icon by A.R.J: gold shield + keyhole, red slash accent,
glossy black inside a rounded frame, transparent outside, no white."""
from PIL import Image, ImageDraw
import math, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = 2048  # supersample, downscaled to targets
GOLD = (232, 185, 62, 255)
GOLD_LIGHT = (255, 217, 112, 255)
RED = (224, 35, 46, 255)
BLACK_TOP = (38, 38, 46, 255)
BLACK_BOTTOM = (8, 8, 11, 255)

def rounded_mask(size, radius, inset):
    m = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(m)
    d.rounded_rectangle([inset, inset, size - inset, size - inset], radius=radius, fill=255)
    return m

def draw_icon(size=S):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    inset = int(size * 0.085)
    radius = int(size * 0.22)
    # glossy black frame body: vertical gradient clipped to rounded frame
    grad = Image.new("RGBA", (size, size))
    gd = ImageDraw.Draw(grad)
    for y in range(size):
        t = y / size
        c = tuple(int(BLACK_TOP[i] + (BLACK_BOTTOM[i] - BLACK_TOP[i]) * t) for i in range(3)) + (255,)
        gd.line([(0, y), (size, y)], fill=c)
    img.paste(grad, (0, 0), rounded_mask(size, radius, inset))
    d = ImageDraw.Draw(img, "RGBA")
    # subtle gloss sweep inside frame
    gloss = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    gd2 = ImageDraw.Draw(gloss)
    gd2.polygon([(inset, inset), (size * 0.72, inset), (size * 0.34, size * 0.52), (inset, size * 0.52)],
                fill=(232, 185, 62, 26))
    img.paste(Image.alpha_composite(img, gloss), (0, 0), rounded_mask(size, radius, inset))
    d = ImageDraw.Draw(img, "RGBA")
    # gold frame ring
    ring = max(6, int(size * 0.014))
    d.rounded_rectangle([inset + ring, inset + ring, size - inset - ring, size - inset - ring],
                        radius=radius - ring, outline=GOLD, width=ring * 2)
    # shield outline (gold), centered, inside safe zone
    cx, top, w, h = size / 2, size * 0.20, size * 0.46, size * 0.60
    pts = []
    # shield path: peaked top edge, straight upper sides, curved taper
    # to a centered bottom point; left side is the mirror of the right.
    right = []
    for i in range(21):  # top edge, center peak to right corner
        t = i / 20
        right.append((cx + (w / 2) * t, top + size * 0.045 * t))
    for i in range(1, 81):  # right side down to bottom point
        t = i / 80
        y = top + size * 0.045 + (h - size * 0.045) * t
        # half-width: full until 45% height, then ease to zero at the point
        taper = 1.0 if t < 0.45 else math.cos((t - 0.45) / 0.55 * math.pi / 2) ** 0.8
        right.append((cx + (w / 2) * taper, y))
    left = [(2 * cx - x, y) for x, y in reversed(right)]
    pts = right + left[1:-1]
    d.polygon(pts, fill=(16, 16, 20, 255))
    d.line(pts + [pts[0]], fill=GOLD, width=max(8, int(size * 0.026)), joint="curve")
    # keyhole: gold circle + stem
    kr = size * 0.075
    ky = size * 0.415
    d.ellipse([cx - kr, ky - kr, cx + kr, ky + kr], fill=GOLD_LIGHT)
    stem_w = size * 0.038
    d.polygon([(cx - stem_w, ky + kr * 0.35), (cx + stem_w, ky + kr * 0.35),
               (cx + stem_w * 1.5, ky + size * 0.17), (cx - stem_w * 1.5, ky + size * 0.17)],
              fill=GOLD_LIGHT)
    # red slash accent across lower shield (privacy: traces blocked)
    sw = max(8, int(size * 0.030))
    d.line([(cx - w * 0.34, size * 0.665), (cx + w * 0.34, size * 0.545)], fill=RED, width=sw)
    return img

def main():
    master = draw_icon()
    for name, px in [("icon-1024.png", 1024), ("icon-512.png", 512), ("icon-192.png", 192)]:
        master.resize((px, px), Image.LANCZOS).save(os.path.join(ROOT, name))
    # contact sheet: circle / squircle / rounded / small sizes on dark + gold backdrop
    icon512 = master.resize((512, 512), Image.LANCZOS)
    cells = []
    def masked(mask_fn, label):
        m = Image.new("L", (512, 512), 0)
        mask_fn(ImageDraw.Draw(m))
        cell = Image.new("RGBA", (512, 512), (24, 24, 30, 255))
        cell.paste(icon512, (0, 0), m)
        cells.append((cell, label))
    masked(lambda d: d.ellipse([6, 6, 506, 506], fill=255), "circle")
    masked(lambda d: d.rounded_rectangle([6, 6, 506, 506], radius=150, fill=255), "squircle")
    masked(lambda d: d.rounded_rectangle([6, 6, 506, 506], radius=90, fill=255), "rounded")
    masked(lambda d: d.rectangle([6, 6, 506, 506], fill=255), "square")
    sheet = Image.new("RGBA", (512 * 4 + 50, 512 + 170), (14, 14, 18, 255))
    d = ImageDraw.Draw(sheet)
    for i, (cell, label) in enumerate(cells):
        x = 10 + i * 522
        sheet.paste(cell, (x, 10))
        d.text((x + 12, 532), label, fill=GOLD)
    # small sizes row
    x = 10
    for px in (96, 64, 48, 32):
        small = master.resize((px, px), Image.LANCZOS)
        sheet.paste(small, (x, 560), small)
        d.text((x, 560 + px + 4), f"{px}px", fill=GOLD)
        x += px + 40
    sheet.save(os.path.join(ROOT, "icon-contact-sheet.png"))
    print("icons written")

if __name__ == "__main__":
    main()
