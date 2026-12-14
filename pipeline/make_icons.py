"""Builds every app icon, splash screen and favicon from the brand logo (Infinity A).

Usage: python3 pipeline/make_icons.py path/to/logo-app-icon.png
Source: brand/logo-app-icon.png in the Ascendant folder (square, near-black purple background, no text).
Writes: android launcher icons (legacy, round, adaptive foreground/background), android splash screens,
www/icons (PWA + favicon), assets/ (Capacitor source images).
"""
import sys, glob, os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RES = os.path.join(ROOT, "android/app/src/main/res")
BG = (2, 0, 5)  # median border colour of the logo file

src = Image.open(sys.argv[1]).convert("RGB")
a = np.asarray(src).astype(int)
ys, xs = np.where(a.max(axis=2) > 90)
MX, MY, MW = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2, xs.max() - xs.min()

# feathered copy of the logo so it melts into the flat background with no visible edge
S = src.size[0]
fade = np.ones((S, S), np.float32)
r = np.linspace(0, 1, int(S * 0.12))
for i, v in enumerate(r):
    fade[i, :] *= v; fade[-1 - i, :] *= v; fade[:, i] *= v; fade[:, -1 - i] *= v
MASK = Image.fromarray((fade * 255).astype(np.uint8))


def compose(w, h, frac):
    """Canvas w x h, logo mark `frac` of the shorter side wide, centred."""
    c = Image.new("RGB", (w, h), BG)
    k = frac * min(w, h) / MW
    size = max(1, round(S * k))
    logo = src.resize((size, size), Image.LANCZOS)
    m = MASK.resize((size, size), Image.LANCZOS)
    c.paste(logo, (round(w / 2 - MX * k), round(h / 2 - MY * k)), m)
    return c


def circle(img):
    m = Image.new("L", (img.size[0] * 4,) * 2, 0)
    ImageDraw.Draw(m).ellipse((0, 0) + m.size, fill=255)
    out = img.convert("RGBA"); out.putalpha(m.resize(img.size, Image.LANCZOS)); return out


def save(img, path):
    os.makedirs(os.path.dirname(path), exist_ok=True); img.save(path)


LEGACY = {"ldpi": 36, "mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
for d, px in LEGACY.items():
    save(compose(px, px, 0.74), f"{RES}/mipmap-{d}/ic_launcher.png")
    save(circle(compose(px, px, 0.64)), f"{RES}/mipmap-{d}/ic_launcher_round.png")
    fg = round(px * 108 / 48)   # adaptive layers are 108dp
    # mark at 50% of the 108dp layer keeps it inside the 66dp safe circle on every launcher mask
    save(compose(fg, fg, 0.50), f"{RES}/mipmap-{d}/ic_launcher_foreground.png")
    save(Image.new("RGB", (fg, fg), BG), f"{RES}/mipmap-{d}/ic_launcher_background.png")

for f in glob.glob(f"{RES}/drawable*/splash.png"):
    w, h = Image.open(f).size
    save(compose(w, h, 0.42), f)

icons = os.path.join(ROOT, "www/icons")
save(compose(192, 192, 0.74), f"{icons}/icon-192.png")
save(compose(512, 512, 0.74), f"{icons}/icon-512.png")
save(compose(512, 512, 0.50), f"{icons}/maskable-512.png")
save(compose(64, 64, 0.80), f"{icons}/favicon-64.png")
save(compose(180, 180, 0.70), f"{icons}/apple-touch-180.png")

assets = os.path.join(ROOT, "assets")
save(compose(1024, 1024, 0.74), f"{assets}/icon-only.png")
save(compose(1024, 1024, 0.50), f"{assets}/icon-foreground.png")
save(Image.new("RGB", (1024, 1024), BG), f"{assets}/icon-background.png")
save(compose(2732, 2732, 0.30), f"{assets}/splash.png")
save(compose(2732, 2732, 0.30), f"{assets}/splash-dark.png")
print("icons written")
