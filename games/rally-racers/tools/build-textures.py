"""Builds the images in assets/ from Poly Haven's CC0 scans. Arguments: the folder with the downloads, and the folder that build-trees wrote."""
import shutil, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter
from scipy.ndimage import gaussian_filter, uniform_filter

SRC, BAKE, OUT = Path(sys.argv[1]), Path(sys.argv[2]), Path(__file__).parent.parent / 'assets'

# Ground: color with height in the alpha channel, and normals.
for a, (b, size) in {'gravel_ground_01': ('road', 2048), 'gravel_floor_02': ('gravel', 1024), 'forrest_ground_01': ('forest', 2048), 'snow_02': ('snow', 1024), 'grass_path_2': ('grass', 1024), 'leaves_forest_ground': ('leaves', 1024)}.items():
    im = Image.open(SRC / f'{a}_Diffuse.jpg').convert('RGB').resize((size, size), Image.LANCZOS)
    h = np.asarray(Image.open(SRC / f'{a}_Displacement.jpg').convert('L').resize((size, size), Image.LANCZOS)).astype(float)
    lo, hi = np.percentile(h, (1, 99))
    im.putalpha(Image.fromarray(((h - lo) / (hi - lo) * 254 + 1).clip(1, 255).astype('u1')))
    im.save(OUT / f'{b}-color.webp', quality=80, alpha_quality=70, exact=True)
    Image.open(SRC / f'{a}_nor_gl.jpg').convert('RGB').resize((1024, 1024), Image.LANCZOS).save(OUT / f'{b}-normal.webp', quality=84)
for a, b in {'kloofendal_48d_partly_cloudy': 'summer', 'evening_road_01': 'autumn', 'kloppenheim_02': 'winter', 'kloofendal_overcast': 'spring'}.items():
    shutil.copy(SRC / f'{a}_puresky.hdr', OUT / f'{b}.hdr')
    # The HDR lights the scene. This sharper picture is the sky you see: the top half, and a little below the horizon.
    sky = Image.open(SRC / f'{a}_puresky.jpg').convert('RGB').resize((6144, 3072), Image.LANCZOS)
    if b == 'winter': sky = sky.filter(ImageFilter.GaussianBlur(1.1)) # Its clear sky is full of camera noise.
    sky.crop((0, 0, 6144, 1632)).save(OUT / f'{b}-sky.webp', quality=76 if b == 'winter' else 84)
def bark():
    """Trunks, side by side: pine, spruce, and birch. Each wraps around."""
    N, c = 512, Image.new('RGB', (1536, 2048))
    for i, (name, light) in enumerate((('pine_bark', 1.1), ('bark_brown_02', .95))):
        im = Image.open(SRC / f'{name}_Diffuse.jpg').convert('RGB').resize((N, N), Image.LANCZOS)
        im = Image.fromarray((np.asarray(im) * light).clip(0, 255).astype('u1'))
        for y in range(0, 2048, N): c.paste(im, (i * N, y))
    # Nobody has scanned a free birch, so this paints one over rough plaster: peeling white bark with dark slits and old branch scars.
    R = np.random.default_rng(4)
    soft = lambda sy, sx: (lambda g: (g - g.min()) / np.ptp(g))(gaussian_filter(R.random((2048, N)), (sy, sx), mode='wrap'))
    grain = np.asarray(Image.open(SRC / 'white_plaster_rough_01_Diffuse.jpg').convert('L').resize((N, N))).astype(float); grain = np.tile(grain / grain.mean(), (4, 1))
    v = (.74 + .16 * soft(3, 60) + .1 * soft(40, 40)) * grain ** 1.6
    tone = np.stack([v, v * (.985 - .05 * soft(60, 30)), v * (.95 - .12 * soft(60, 30))], -1)
    yy, xx = np.mgrid[0:2048, 0:N]
    dark = np.zeros((2048, N))
    def blot(x, y, w, h, k):
        dx = (xx - x + N / 2) % N - N / 2; dy = (yy - y + 1024) % 2048 - 1024
        np.maximum(dark, k * np.clip(1.6 - ((dx / w) ** 2 + ((dy + np.abs(dx) * .22 * (h > 9)) / h) ** 2) * 1.6, 0, 1), out=dark)
    for _ in range(330): blot(R.random() * N, R.random() * 2048, R.uniform(6, 42), R.uniform(1.2, 3), R.uniform(.35, .85))
    for _ in range(20): blot(R.random() * N, R.random() * 2048, R.uniform(18, 46), R.uniform(10, 26), 1)
    dark *= .55 + .9 * soft(2, 4)
    out = tone * (1 - dark[..., None]) + np.array([.1, .085, .075]) * dark[..., None]
    c.paste(Image.fromarray((out.clip(0, 1) * 255).astype('u1')), (2 * N, 0))
    return c

def bleed(im):
    """Spreads color under the transparent parts, so edges don't turn dark in the distance."""
    rgb, a = np.array(im.convert('RGB')).astype(float), np.array(im)[..., 3:] / 255.
    out, w = rgb * a, a.copy()
    for r in (2, 6, 18, 60, 200):
        b = uniform_filter(np.dstack([rgb * a, a]), (2 * r + 1, 2 * r + 1, 1))
        fill = (w < .02) & (b[..., 3:] > .002)
        out = np.where(fill, b[..., :3] / np.maximum(b[..., 3:], 1e-4), out)
        w = np.where(fill, 1, w)
    out = np.where(a > .02, rgb, out)
    return Image.fromarray(np.dstack([out.clip(0, 255), a * 255]).astype('u1'))

# The gaps in a picture take the color of the leaves next to them, so distant trees don't get dark rims.
boughs = Image.open(BAKE / 'boughs-color.png').convert('RGBA').resize((2048, 2048), Image.LANCZOS)
bleed(boughs).save(OUT / 'boughs-color.webp', quality=82, alpha_quality=88, exact=True)
n = np.asarray(Image.open(BAKE / 'boughs-normal.png').convert('RGBA').resize((1024, 1024), Image.LANCZOS)).astype(float); a = n[..., 3:] / 255
Image.fromarray((n[..., :3] * a + np.array([128, 128, 255]) * (1 - a)).astype('u1')).save(OUT / 'boughs-normal.webp', quality=80)
bleed(Image.open(BAKE / 'meadow.png').convert('RGBA').resize((2048, 1024), Image.LANCZOS)).save(OUT / 'meadow.webp', quality=82, alpha_quality=88, exact=True)
bark().save(OUT / 'bark.webp', quality=82)
for m, n in (('diff', 'color'), ('nor_gl', 'normal')): Image.open(SRC / f'rock_moss_set_01_{m}_1k.jpg').convert('RGB').save(OUT / f'rock-{n}.webp', quality=80)
