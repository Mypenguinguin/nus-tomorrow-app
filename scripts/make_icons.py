"""Draw the app icon as SVG and PNG. Needs Pillow:  python scripts/make_icons.py"""
import pathlib

from PIL import Image, ImageDraw

ROOT = pathlib.Path(__file__).resolve().parent.parent
NAVY, WHITE, SKY, DAWN = "#0b3d91", "#ffffff", "#7fa8ee", "#ff9a4d"

# A day's timetable as three rows of classes, with a line for now. (x, y, width, colour) on a 512 grid.
BARS = [(96, 136, 130, WHITE), (248, 136, 168, SKY), (96, 224, 208, SKY), (326, 224, 90, WHITE), (96, 312, 84, SKY), (202, 312, 214, WHITE)]
BAR_HEIGHT, BAR_RADIUS = 64, 18
LINE = (286, 92, 14, 328)


def svg() -> str:
    rects = "\n".join(
        f'  <rect x="{x}" y="{y}" width="{w}" height="{BAR_HEIGHT}" rx="{BAR_RADIUS}" fill="{c}"/>' for x, y, w, c in BARS
    )
    x, y, w, h = LINE
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">\n'
        f'  <rect width="512" height="512" rx="112" fill="{NAVY}"/>\n{rects}\n'
        f'  <rect x="{x - 8}" y="{y - 8}" width="{w + 16}" height="{h + 16}" rx="15" fill="{NAVY}"/>\n'
        f'  <rect x="{x}" y="{y}" width="{w}" height="{h}" rx="7" fill="{DAWN}"/>\n</svg>\n'
    )


def png(size: int, *, radius: float = 0, scale: float = 1, mono: bool = False) -> Image.Image:
    k = 4 * size / 512
    image = Image.new("RGBA", (size * 4, size * 4), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    if not mono:
        draw.rounded_rectangle((0, 0, size * 4 - 1, size * 4 - 1), radius * k, fill=NAVY)

    def box(x, y, w, h, r, fill):
        a = [(256 + (v - 256) * scale) * k for v in (x, y, x + w, y + h)]
        draw.rounded_rectangle(a, r * scale * k, fill=fill)

    for x, y, w, colour in BARS:
        box(x, y, w, BAR_HEIGHT, BAR_RADIUS, WHITE if mono else colour)
    x, y, w, h = LINE
    box(x - 8, y - 8, w + 16, h + 16, 15, (0, 0, 0, 0) if mono else NAVY)
    box(x, y, w, h, 7, WHITE if mono else DAWN)
    return image.resize((size, size), Image.LANCZOS)


(ROOT / "icon.svg").write_text(svg(), encoding="utf-8", newline="\n")
icons = ROOT / "icons"
icons.mkdir(exist_ok=True)
png(192, radius=112).save(icons / "icon-192.png", optimize=True)
png(512, radius=112).save(icons / "icon-512.png", optimize=True)
png(512, scale=0.78).save(icons / "maskable-512.png", optimize=True)
png(180).convert("RGB").save(icons / "apple-touch-icon.png", optimize=True)
png(96, scale=1.3, mono=True).save(icons / "badge.png", optimize=True)
print("Icons written")
