
import numpy as np
from PIL import Image
import os
OUT = r'D:\projects\dsq\starloom\public\textures'
os.makedirs(OUT, exist_ok=True)
def noise(size, seed):
    rs = np.random.RandomState(seed)
    return rs.rand(size, size).astype(np.float32)
def fbm(size, base, octaves, seed, gain=0.5, lac=2):
    total = np.zeros((size, size), np.float32); amp = 1.0; norm = 0.0
    for o in range(octaves):
        cells = base * (lac ** o)
        cells = int(cells)
        rs = np.random.RandomState(seed + o * 13)
        n = rs.rand(cells, cells).astype(np.float32)
        im = Image.fromarray(n, mode='F').resize((size, size), Image.BICUBIC)
        arr = np.asarray(im, np.float32)
        total += arr * amp; norm += amp; amp *= gain
    total /= norm
    return total
S = 1024
# seamless-ish noise in longitude: blend edges by rolling the noise per row? keep simple; seams at lon 0 are behind start view mostly
cont = fbm(S, 4, 6, 11, gain=0.55)
detail = fbm(S, 24, 4, 37, gain=0.5)
ridge = fbm(S, 8, 5, 71, gain=0.55)
elev = cont * 0.62 + ridge * 0.25 + detail * 0.13
elev = (elev - elev.min()) / (elev.max() - elev.min())
# add a few height bumps / craters feel
yy = np.linspace(-1, 1, S)[:, None]
lat = np.abs(np.arcsin(yy))
# colour ramp
stops = [(0.00,(5,20,44)),(0.30,(8,34,68)),(0.45,(12,58,92)),(0.495,(22,96,124)),(0.505,(86,148,150)),(0.52,(214,204,158)),
         (0.55,(74,130,86)),(0.64,(46,104,70)),(0.72,(96,118,78)),(0.80,(132,116,92)),(0.88,(150,142,128)),(0.95,(214,218,224)),(1.0,(244,247,250))]
def ramp(t):
    out = np.zeros(t.shape + (3,), np.float32)
    for i in range(len(stops)-1):
        t0,c0 = stops[i]; t1,c1 = stops[i+1]
        m = (t >= t0) & (t <= t1 if i == len(stops)-2 else t < t1)
        u = np.clip((t - t0) / (t1 - t0), 0, 1)[m][:, None]
        out[m] = np.array(c0, np.float32) * (1-u) + np.array(c1, np.float32) * u
    return out
rgb = ramp(elev.ravel()).reshape(S, S, 3)
# vary vegetation hue with another noise
hue = fbm(S, 6, 4, 91)
rgb[..., 1] *= (0.86 + 0.28 * hue)
rgb[..., 0] *= (0.9 + 0.2 * hue)
# details
rgb *= (0.9 + 0.2 * fbm(S, 64, 3, 53))[..., None]
# ice caps at high latitude
ice = np.clip((lat - 1.08) / 0.38, 0, 1) ** 0.9
ice_col = np.array([232, 240, 248], np.float32)
rgb = rgb * (1 - ice[..., None]) + ice_col * ice[..., None]
# ocean deep gets slightly darker at poles
img = Image.fromarray(np.uint8(np.clip(rgb, 0, 255)), 'RGB')
img.save(os.path.join(OUT, 'planet_albedo.png'))
img.resize((256, 256), Image.LANCZOS).save(os.path.join(OUT, 'planet_preview.png'))
print('planet albedo', img.size, 'saved')
