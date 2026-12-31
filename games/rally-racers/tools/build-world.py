"""Builds assets/world.bin: the real Ouninpohja, from open data. See ../README.md for how to run it.

Reads (in the folder given as the first argument):
  roads.json, land.json      Overpass API output (OpenStreetMap)
  dem.npy                    NLS Finland elevation model 2 m, cropped to BOX
  manty, kuusi, koivu, keskipituus .npy   Luke multi-source forest inventory, 16 m
"""
import gzip, json, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from pyproj import Transformer
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import distance_transform_edt, gaussian_filter, gaussian_filter1d, grey_closing, map_coordinates, maximum_filter1d

SRC = Path(sys.argv[1])
X0, Y0, X1, Y1 = BOX = 387000, 6844800, 403200, 6858800
OX, OY = 395000, 6851800  # game origin; game x is east, game z is south
LENGTH = 25340  # metres of road: 40 before the start, 25 km, 300 after the finish
STEP, CELL, TILE, CORRIDOR = 2, 2, 64, 100

to3067 = Transformer.from_crs(4326, 3067, always_xy=True).transform
line = lambda geometry: np.array([to3067(p['lon'], p['lat']) for p in geometry])
roads = {e['id']: e for e in json.load(open(SRC / 'roads.json'))['elements'] if e['type'] == 'way'}
land = json.load(open(SRC / 'land.json'))['elements']
dem = np.load(SRC / 'dem.npy')
height = lambda x, y: map_coordinates(dem, [(Y1 - y) / 2 - .5, (x - X0) / 2 - .5], order=1)

# The 1981-1985 route: Kakaristo, right at Mutanen, left at Hamepohja. Negative ids are driven backwards.
ROUTE = [-909344115, -909344116, -77121562, -179417086, -66942106, 66942098, 77121546, 696250440, 696250441, -66942107]
P = []
for i in ROUTE:
    w = line(roads[abs(i)]['geometry'])[::1 if i > 0 else -1]
    assert not P or np.hypot(*(w[0] - P[-1])) < 1, f'way {i} does not connect'
    P += list(w[1:] if P else w)
P = np.array(P)

def along(C):
    return np.r_[0, np.cumsum(np.hypot(*np.diff(C, axis=0).T))]

def resample(C, step):
    d = along(C)
    keep = np.r_[True, np.diff(d) > .05]
    s = np.arange(0, d[-1], step)
    return np.c_[PchipInterpolator(d[keep], C[keep, 0])(s), PchipInterpolator(d[keep], C[keep, 1])(s)]

def normals(C, sigma):
    t = np.gradient(gaussian_filter1d(C, sigma, axis=0, mode='nearest'), axis=0)
    t /= np.hypot(*t.T)[:, None]
    return np.c_[-t[:, 1], t[:, 0]]

# Move the mapped line sideways onto the road in the scan: a level strip with lower ground on both sides.
C = resample(P, 1.0)
n = normals(C, 6)
cand = np.arange(-6, 6.1, .5)
H = np.array([height(*(C + o * n).T) for o in np.arange(-12, 12.1, .5)])
cost = []
for o in cand:
    c = int(round((o + 12) * 2))
    road = H[c - 4:c + 5]
    ditch = np.minimum(H[c - 11:c - 8].min(0), H[c + 9:c + 12].min(0))
    cost.append(road.std(0).clip(0, .3) - np.clip(road.mean(0) - ditch, -.3, .6) + abs(o) * .01)
cost = gaussian_filter1d(np.array(cost), 25, axis=1)
J, back, D = cost[:, 0], [], abs(cand[:, None] - cand[None]) * .5
for j in range(1, cost.shape[1]):
    q = J[:, None] + D
    b = q.argmin(0)
    back.append(b)
    J = q[b, np.arange(len(cand))] + cost[:, j]
i = J.argmin()
path = [i]
for b in back[::-1]:
    i = b[i]
    path.append(i)
off = gaussian_filter1d(cand[np.array(path[::-1])], 12)
print(f'moved onto the scanned road by {off.mean():+.2f} m on average, {abs(off).max():.1f} m at most')
C = resample(gaussian_filter1d(C + n * off[:, None], 3, axis=0, mode='nearest'), 1.0)
soft, hard = gaussian_filter1d(C, 5, axis=0, mode='nearest'), gaussian_filter1d(C, 12, axis=0, mode='nearest')
h = np.unwrap(np.arctan2(*np.gradient(soft, axis=0).T[::-1]))
tight = gaussian_filter1d(maximum_filter1d((abs(np.gradient(h)) > 1 / 14).astype(float), 51), 8)[:, None]
C = resample(soft * (1 - tight) + hard * tight, 1.0)[:LENGTH + 1]
n = normals(C, 3)

# Road surface: centreline height plus the cross slope, both smoothed to below the scanner's noise.
X = np.array([height(*(C + o * n).T) for o in np.arange(-2.5, 2.6, .5)])
o = np.arange(-2.5, 2.6, .5)[:, None]
Z = X.mean(0)
# The survey removes bridges. Where the road drops into a narrow trench, put the deck back.
dip = maximum_filter1d((grey_closing(Z, 31) - Z > .9).astype(int), 13) > 0
Z = np.interp(np.arange(len(Z)), np.flatnonzero(~dip), Z[~dip])
print(f'bridges at {np.flatnonzero(np.diff(dip.astype(int)) == 1)}')
Z = gaussian_filter1d(Z, 3.5)
bank = np.where(dip, 0, 1) * np.clip(gaussian_filter1d((X * o).sum(0) / (o ** 2).sum(), 8), -.09, .09)
C, Z, bank, n = C[::STEP], Z[::STEP], bank[::STEP], n[::STEP]
N = len(C)
k = np.gradient(np.unwrap(np.arctan2(*np.gradient(C, axis=0).T[::-1])), STEP)
kv = gaussian_filter1d(np.gradient(np.gradient(Z, STEP), STEP), 1)
v = 130 / 3.6
fly = kv * v * v < -9.81
print(f'{N} points, tightest corner {1 / abs(k).max():.1f} m at {abs(k).argmax() * STEP}, {Z.min():.0f}-{Z.max():.0f} m above sea, {(np.diff(fly.astype(int)) == 1).sum()} crests throw a car at 130 km/h')

# Ground cover at 2 m: 0 forest, 1 field, 2 water, 3 yard, 4 side road.
W, HT = dem.shape[1], dem.shape[0]
cover = Image.new('L', (W, HT), 0)
draw = ImageDraw.Draw(cover)
px = lambda A: [((x - X0) / 2, (Y1 - y) / 2) for x, y in A]
def polygons(e):
    if e['type'] == 'way':
        return [line(e['geometry'])] if len(e['geometry']) > 2 else []
    ways = [line(m['geometry']) for m in e['members'] if m['role'] == 'outer' and 'geometry' in m]
    rings = []
    while ways:
        ring = ways.pop()
        while np.hypot(*(ring[0] - ring[-1])) > 1:
            j = next((j for j, w in enumerate(ways) if min(np.hypot(*(w[0] - ring[-1])), np.hypot(*(w[-1] - ring[-1]))) < 1), None)
            if j is None:
                break
            w = ways.pop(j)
            ring = np.r_[ring, w if np.hypot(*(w[0] - ring[-1])) < 1 else w[::-1]]
        rings.append(ring)
    return rings
KIND = {'farmland': 1, 'meadow': 1, 'residential': 3, 'farmyard': 3, 'industrial': 3, 'quarry': 3}
for value in (3, 1, 2):
    for e in land:
        t = e['tags']
        kind = 2 if t.get('natural') == 'water' else KIND.get(t.get('landuse'), 0)
        if kind == value:
            for ring in polygons(e):
                if len(ring) > 2:
                    draw.polygon(px(ring), fill=kind)
used = {abs(i) for i in ROUTE}
WIDTH = {'track': 1.5, 'path': 0, 'footway': 0, 'cycleway': 0}
for e in roads.values():
    w = WIDTH.get(e['tags']['highway'], 2)
    if w and e['id'] not in used:
        draw.line(px(line(e['geometry'])), fill=4, width=round(w))
cover = np.array(cover)

# Tiles of ground near the road.
d = np.ones((HT, W), bool)
ii, jj = ((Y1 - C[:, 1]) / 2).astype(int), ((C[:, 0] - X0) / 2).astype(int)
d[ii, jj] = False
dist = distance_transform_edt(d) * 2
tiles, heights, covers = [], [], []
S = TILE * CELL
for tx in range(int(np.floor((X0 - OX) / S)) + 1, int((X1 - OX) / S) - 1):
    for tz in range(int(np.floor((OY - Y1) / S)) + 1, int((OY - Y0) / S) - 1):
        c0, r0 = (tx * S + OX - X0) // 2, (tz * S - OY + Y1) // 2
        if dist[r0:r0 + TILE, c0:c0 + TILE].min() > CORRIDOR:
            continue
        gx, gz = np.meshgrid(np.arange(TILE + 1) * CELL + tx * S, np.arange(TILE + 1) * CELL + tz * S)
        g = np.round(height((gx + OX).ravel(), (OY - gz).ravel()) * 50).astype('<i4').reshape(TILE + 1, TILE + 1)
        tiles.append((tx, tz))
        heights.append(g)
        covers.append(cover[r0:r0 + TILE, c0:c0 + TILE])
print(len(tiles), 'tiles')
g = np.array(heights)
g = np.diff(np.diff(g, axis=2, prepend=0), axis=1, prepend=0)  # small numbers compress well
assert abs(g).max() < 32768

# The whole area at 32 m, and forest at 16 m.
fx, fy = np.meshgrid(np.arange(X0 + 16, X1, 32), np.arange(Y1 - 16, Y0, -32))
far = np.round(map_coordinates(gaussian_filter(dem, 4), [(Y1 - fy) / 2 - .5, (fx - X0) / 2 - .5], order=1) * 10).astype('<u2')
def vmi(name):
    a = np.load(SRC / f'{name}.npy').astype(int)
    return np.where(a > 30000, 0, a)
top = vmi('keskipituus') / 10
q = lambda a: np.clip(np.round(a / 20), 0, 15).astype('u1')
R, K = top.shape
near = np.array(Image.fromarray(dist.astype('f4')).resize((K, R)))[:R, :K] < 700
mask = near.astype('u1')
wood = np.stack([(q(vmi('manty')) << 4 | q(vmi('kuusi'))) * mask, (q(vmi('koivu')) << 4 | np.clip(np.round(top / 2), 0, 15).astype('u1')) * mask])
kinds = np.array(Image.fromarray(cover).resize((K, R), Image.NEAREST))
kinds = np.where((kinds == 0) & (top < 1), 5, kinds).astype('u1')  # 5: open ground, bog, or clear-cut

houses = []
for e in land:
    if 'building' in e['tags'] and e['type'] == 'way':
        A = line(e['geometry'])[:-1]
        c = A.mean(0)
        near_road = np.hypot(*(C - c).T).min()
        if 9 < near_road < 160 and len(A) >= 4:
            edges = np.diff(np.r_[A, A[:1]], axis=0)
            u = edges[np.hypot(*edges.T).argmax()]
            u /= np.hypot(*u)
            a, b = A @ u, A @ np.array([-u[1], u[0]])
            c = u * (a.max() + a.min()) / 2 + np.array([-u[1], u[0]]) * (b.max() + b.min()) / 2
            houses.append([c[0] - OX, OY - c[1], np.ptp(a), np.ptp(b), np.arctan2(u[1], u[0])])
print(len(houses), 'buildings')

parts = {
    'road': np.c_[C[:, 0] - OX, OY - C[:, 1], Z, bank].astype('<f4').T,
    'tiles': np.array(tiles, '<i2'), 'heights': g.astype('<i2'), 'covers': np.array(covers, 'u1'),
    'far': np.diff(far.astype(int), axis=1, prepend=0).astype('<i2'), 'wood': wood, 'kinds': kinds, 'houses': np.array(houses, '<f4'),
}
head = {'step': STEP, 'cell': CELL, 'tile': TILE, 'box': [X0 - OX, OY - Y1, X1 - OX, OY - Y0], 'parts': {}}
body = b''
for name, a in parts.items():
    head['parts'][name] = {'type': a.dtype.str[1:], 'shape': a.shape, 'at': len(body)}
    body += a.tobytes()
    body += b'\0' * (-len(body) % 4)
j = json.dumps(head).encode()
j += b' ' * (-len(j) % 4)
out = Path(__file__).parent.parent / 'assets/world.bin'
# Not named .gz, because some servers would unpack it on the way.
out.write_bytes(gzip.compress(len(j).to_bytes(4, 'little') + j + body, 9, mtime=0))
print(out.name, out.stat().st_size // 1024, 'KB')
if len(sys.argv) > 2:  # A debug picture
    gx = np.gradient(dem, 2, axis=1) - np.gradient(dem, 2, axis=0)
    shade, sheet = np.clip(150 + gx * 350, 0, 255).astype('u1'), Image.new('RGB', (1260, 840))
    for i, s in enumerate((300, 5000, 11270, 14000, 18600, 24400)):
        r, c = ii[s // STEP], jj[s // STEP]
        im = Image.fromarray(shade[r - 70:r + 70, c - 70:c + 70]).convert('RGB').resize((420, 420), Image.NEAREST)
        ImageDraw.Draw(im).line([((a - c + 70) * 3, (b - r + 70) * 3) for a, b in px(C)], fill=(255, 60, 0))
        sheet.paste(im, (i % 3 * 420, i // 3 * 420))
    sheet.save(sys.argv[2])
