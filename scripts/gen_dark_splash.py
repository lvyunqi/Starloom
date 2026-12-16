
from PIL import Image, ImageDraw
import numpy as np, os
base = r'D:\projects\dsq\starloom\android\app\src\main\res'
# 1) dark splash for every splash.png under drawable* dirs (keep original icons? originals are plain white, so just replace with dark gradient + simple star mark)
for root, dirs, files in os.walk(base):
    for f in files:
        if f == 'splash.png':
            p = os.path.join(root, f)
            im = Image.open(p); w, h = im.size
            arr = np.zeros((h, w, 3), np.float32)
            yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
            d = np.sqrt(((xx - w/2) / (w*0.7))**2 + ((yy - h/2) / (h*0.7))**2)
            t = np.clip(1 - d, 0, 1)
            arr[..., 0] = 4 + 22 * t; arr[..., 1] = 8 + 44 * t; arr[..., 2] = 18 + 78 * t
            out = Image.fromarray(np.uint8(np.clip(arr, 0, 255)), 'RGB')
            dr = ImageDraw.Draw(out)
            cx, cy, r = w // 2, h // 2, int(min(w, h) * 0.11)
            dr.ellipse([cx - r, cy - r, cx + r, cy + r], outline=(120, 210, 255), width=max(2, r // 7))
            dr.ellipse([cx - r//3, cy - r//3, cx + r//3, cy + r//3], fill=(255, 190, 100))
            out.save(p)
            print('splash', os.path.relpath(p, base), w, h)
print('done')
