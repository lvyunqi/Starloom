# -*- coding: utf-8 -*-
import math, os
from PIL import Image, ImageDraw
out = r'D:\projects\dsq\starloom\public\icons'
os.makedirs(out, exist_ok=True)
def make(size, maskable=False):
    S = 4
    n = size * S
    img = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # background rounded square
    if maskable:
        d.rectangle([0, 0, n, n], fill=(7, 11, 22, 255))
    else:
        d.rounded_rectangle([0, 0, n, n], radius=int(n * 0.22), fill=(7, 11, 22, 255))
    cx, cy = n / 2, n / 2
    # star glow
    for r in range(int(n * 0.36), 0, -4):
        a = int(255 * (1 - r / (n * 0.36)) ** 1.8 * 0.9)
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(255, 168, 60, a))
    rr = n * (0.21 if maskable else 0.24)
    d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=(255, 214, 120, 255))
    d.ellipse([cx - rr * 0.62, cy - rr * 0.62, cx + rr * 0.62, cy + rr * 0.62], fill=(255, 246, 214, 255))
    # orbit ring (ellipse) drawn as polyline, front half
    orb = n * 0.34
    thick = max(2, int(n * 0.022))
    pts = [(cx + orb * math.cos(t), cy + orb * 0.36 * math.sin(t)) for t in [i * math.pi / 60 for i in range(121)]]
    d.line(pts, fill=(110, 220, 255, 255), width=thick, joint='curve')
    # small sail nodes on the ring
    for t in (-0.25, 0.55, 1.5, 2.4, 2.95):
        x = cx + orb * math.cos(t); y = cy + orb * 0.36 * math.sin(t)
        r2 = n * 0.028
        d.ellipse([x - r2, y - r2, x + r2, y + r2], fill=(220, 250, 255, 255))
    img = img.resize((size, size), Image.LANCZOS)
    img.save(os.path.join(out, 'icon-%s.png' % ('maskable-512' if maskable else str(size))))
for s in (192, 512):
    make(s)
make(512, True)
print('icons done', sorted(os.listdir(out)))
