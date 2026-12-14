"""Cut out a generated character image and fit it to the framing of an existing hero still.

Usage: python3 pipeline/fit_art.py <generated.png> <reference key> <output key>
  e.g. python3 pipeline/fit_art.py gemini.png male_signature male_signature_s2
Removes the background (rembg, isnet-anime model), scales the figure so its height matches the
reference figure, puts its feet where the reference's feet are, and writes
www/assets/hero/<output key>.webp at the reference's canvas size. Switching stage or outfit then
keeps the hunter the same size and position on screen.
"""
import os, sys
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HERO = os.path.join(ROOT, "www/assets/hero")


def bbox(img):
    a = np.asarray(img.getchannel("A")) > 40
    ys, xs = np.where(a)
    return xs.min(), ys.min(), xs.max(), ys.max()


def fit(src, ref_key, out_key, session=None):
    from rembg import remove, new_session
    session = session or new_session("isnet-anime")
    ref = Image.open(os.path.join(HERO, ref_key + ".webp")).convert("RGBA")
    im = Image.open(src).convert("RGB")
    im.thumbnail((1400, 2100))
    cut = remove(im, session=session, post_process_mask=True)
    # floor shadows: background-coloured pixels the model kept near the feet
    src_a = np.asarray(im).astype(int)
    bg = np.median(np.concatenate([src_a[:20, :20].reshape(-1, 3), src_a[:20, -20:].reshape(-1, 3)]), axis=0)
    c = np.asarray(cut).copy()
    rgb = c[..., :3].astype(int); sat = rgb.max(-1) - rgb.min(-1)
    near_bg = (np.abs(rgb - bg).sum(-1) < 60) | ((sat < 20) & (rgb.mean(-1) > 95))
    rows = np.where((c[..., 3] > 40).any(1))[0]
    foot = np.zeros(c.shape[:2], bool); foot[int(rows.max() - (rows.max() - rows.min()) * 0.06):] = True
    c[..., 3] = np.where(near_bg & foot, 0, c[..., 3])
    cut = Image.fromarray(c)
    # drop stray specks (watermark, dust) far from the figure: keep the largest connected blob region by rows/cols
    a = np.asarray(cut).copy()
    alpha = a[..., 3]
    cols = np.where((alpha > 40).sum(0) > 3)[0]
    rows = np.where((alpha > 40).sum(1) > 3)[0]
    mask = np.zeros_like(alpha); mask[rows.min():rows.max() + 1, cols.min():cols.max() + 1] = 1
    a[..., 3] = alpha * mask
    cut = Image.fromarray(a)
    rx0, ry0, rx1, ry1 = bbox(ref)
    cx0, cy0, cx1, cy1 = bbox(cut)
    k = (ry1 - ry0) / (cy1 - cy0)
    cut = cut.resize((round(cut.width * k), round(cut.height * k)), Image.LANCZOS)
    cx0, cy0, cx1, cy1 = bbox(cut)
    canvas = Image.new("RGBA", ref.size, (0, 0, 0, 0))
    dx = round((rx0 + rx1) / 2 - (cx0 + cx1) / 2)
    dy = ry1 - cy1
    canvas.paste(cut, (dx, dy), cut)
    out = os.path.join(HERO, out_key + ".webp")
    canvas.save(out, "WEBP", quality=88, method=6)
    return out


if __name__ == "__main__":
    print(fit(sys.argv[1], sys.argv[2], sys.argv[3]))
