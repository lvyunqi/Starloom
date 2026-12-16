
from PIL import Image, ImageDraw, ImageFilter
import random, math, json
random.seed(7)
R = 512
# ---- noise helper: value-noise-ish via multiple blurred random layers ----
def noise_field(size, scales):
    acc = Image.new('F', (size, size), 0.0)
    import numpy as np
    a = np.zeros((size, size), dtype=np.float32)
    for (cells, amp) in scales:
        small = np.random.RandomState(cells * 131 + int(amp * 100)).rand(cells, cells).astype(np.float32)
        im = Image.fromarray(small, mode='F').resize((size, size), Image.BICUBIC)
        arr = np.asarray(im, dtype=np.float32)
        a += arr * amp
    a = (a - a.min()) / (a.max() - a.min() + 1e-6)
    return a
import numpy as np
n1 = noise_field(R, [(4, 0.5), (8, 0.4), (16, 0.3), (32, 0.25), (64, 0.15)])
n2 = noise_field(R, [(6, 0.5), (12, 0.35), (24, 0.3), (48, 0.2)])
n3 = noise_field(R, [(64, 1.0), (128, 0.7), (256, 0.5)])
def to_img(a):
    return Image.fromarray(np.uint8(np.clip(a, 0, 1) * 255), 'L')
to_img(n1).save(r'D:\projects\dsq\starloom\public\textures\_noise1.png')
to_img(n2).save(r'D:\projects\dsq\starloom\public\textures\_noise2.png')
to_img(n3).save(r'D:\projects\dsq\starloom\public\textures\_noise3.png')
# ---- planet albedo: temperate teal-green continents / ocean ----
# elevation field: combine n1 (continents) and n2
elev = n1 * 0.72 + n2 * 0.28
albedo = np.zeros((R, R, 3), dtype=np.float32)
# colour ramp
def ramp(t):
    # t in 0..1 ; ocean deep -> shallow -> beach -> grass -> forest -> rock -> snow
    stops = [(0.00, (8, 24, 46)), (0.36, (12, 42, 72)), (0.47, (20, 78, 104)), (0.50, (24, 96, 108)), (0.515, (86, 132, 104)),
             (0.55, (52, 108, 84)), (0.66, (38, 92, 70)), (0.76, (96, 116, 92)), (0.86, (128, 124, 112)), (0.95, (210, 214, 214)), (1.0, (240, 244, 248))]
    for i in range(len(stops) - 1):
        t0, c0 = stops[i]; t1, c1 = stops[i+1]
        if t0 <= t <= t1:
            u = (t - t0) / (t1 - t0)
            return tuple(c0[k] + (c1[k] - c0[k]) * u for k in range(3))
    return stops[-1][1]
flat = elev.ravel()
cols = np.array([ramp(float(v)) for v in flat], dtype=np.float32).reshape(R, R, 3)
# detail shading from n3
detail = (n3 - 0.5) * 26
cols = np.clip(cols + detail[..., None], 0, 255).astype(np.uint8)
tex = Image.fromarray(cols, 'RGB')
# subtle latitude climate bands: polar caps for the globe parts
arr = np.asarray(tex).astype(np.float32) / 255.0
yy = np.linspace(-1, 1, R)
lat = np.arcsin(yy)
ice = np.clip((np.abs(lat) - 0.95) / 0.3, 0, 1)  # radians from equator; ~54deg+
ice2 = ice[:, None, None]
arr = arr * (1 - ice2) + np.array([0.88, 0.93, 0.97]) * ice2
tex2 = Image.fromarray(np.uint8(np.clip(arr, 0, 1) * 255), 'RGB')
tex2 = tex2.filter(ImageFilter.GaussianBlur(0.5))
tex2.save(r'D:\projects\dsq\starloom\public\textures\planet_albedo.png')
tex2.resize((256, 256), Image.LANCZOS).save(r'D:\projects\dsq\starloom\public\textures\planet_preview.png')
print('saved planet albedo', tex2.size)
# ---- glow sprites ----
def radial_sprite(size, color=(255, 255, 255), power=2.2, name='glow.png'):
    yy, xx = np.mgrid[-1:1:size*1j, -1:1:size*1j]
    d = np.sqrt(xx*xx + yy*yy)
    a = np.clip(1 - d, 0, 1) ** power
    rgba = np.zeros((size, size, 4), dtype=np.uint8)
    rgba[..., 0] = color[0]; rgba[..., 1] = color[1]; rgba[..., 2] = color[2]
    rgba[..., 3] = (a * 255).astype(np.uint8)
    Image.fromarray(rgba, 'RGBA').save(r'D:\projects\dsq\starloom\public\textures\%s' % name)
radial_sprite(64, (255, 186, 80), 1.7, 'glow_orange.png')
radial_sprite(64, (140, 220, 255), 2.0, 'glow_cyan.png')
radial_sprite(64, (255, 236, 180), 1.5, 'glow_sun.png')
radial_sprite(32, (255, 255, 255), 1.2, 'spark.png')
print('done sprites')
