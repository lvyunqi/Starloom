
import numpy as np
from PIL import Image
S = 512
rs = np.random.RandomState(123)
def fbm(size, base, octaves, seed):
    total = np.zeros((size, size), np.float32); amp = 1.0; norm = 0.0
    for o in range(octaves):
        cells = int(base * (2 ** o))
        rs = np.random.RandomState(seed + o * 17)
        n = rs.rand(cells, cells).astype(np.float32)
        im = Image.fromarray(n, mode='F').resize((size, size), Image.BICUBIC)
        total += np.asarray(im, np.float32) * amp; norm += amp; amp *= 0.55
    return total / norm
n = fbm(S, 6, 6, 7) * 0.7 + fbm(S, 16, 4, 31) * 0.3
n = (n - n.min()) / (n.max() - n.min())
alpha = np.clip((n - 0.52) * 3.2, 0, 1)
rgba = np.zeros((S, S, 4), np.uint8)
rgba[..., 0:3] = 255
rgba[..., 3] = (alpha * 255).astype(np.uint8)
Image.fromarray(rgba, 'RGBA').save(r'D:\projects\dsq\starloom\public\textures\clouds.png')
print('clouds saved')
