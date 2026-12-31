"""Step 1 of the trees: groups the needles of Poly Haven's scanned trees into boughs, and grows birches.
Arguments: the folder with the glTF downloads, and an output folder that build-trees.mjs reads."""
import json, math, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
from scipy.cluster.vq import kmeans2
from scipy.spatial import cKDTree

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
CT, NC = {5126: '<f4', 5125: '<u4', 5123: '<u2'}, {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}
# name: (scan, letter, boughs, cards per bough, material of the needles)
SCANS = {'spruce0': ('fir_sapling_medium', 'a', 420, 1), 'spruce1': ('fir_sapling_medium', 'b', 340, 1), 'spruce2': ('fir_tree_01', 'a', 760, 1),
         'pine0': ('pine_tree_01', 'a', 620, 2), 'pine1': ('pine_tree_01', 'b', 560, 2), 'pine2': ('pine_tree_01', 'c', 560, 2)}

def scan(asset, letter):
    g = json.loads((SRC / asset / f'{asset}.gltf').read_text())
    raw = np.memmap(SRC / asset / f'{asset}.bin', 'u1', 'r')
    def acc(i):
        a = g['accessors'][i]; v = g['bufferViews'][a['bufferView']]; n = NC[a['type']]; d = np.dtype(CT[a['componentType']])
        o = v.get('byteOffset', 0) + a.get('byteOffset', 0)
        return np.frombuffer(raw[o:o + a['count'] * n * d.itemsize].tobytes(), d).reshape(-1, n)
    leaf, wood = [], []
    for n in g['nodes']:
        if f'_{letter}_LOD0' not in n.get('name', ''): continue
        for p in g['meshes'][n['mesh']]['primitives']:
            name = g['materials'][p['material']]['name']
            if 'dead' in name: continue
            part = [acc(p['attributes'][k]) for k in ('POSITION', 'NORMAL', 'TEXCOORD_0')] + [acc(p['indices']).ravel().astype('u4')]
            (leaf if 'twig' in name else wood).append(part)
    return leaf[0], wood

def tube(points, radii, sides=5):
    P, N, U, I = [], [], [], []
    for k, (p, r) in enumerate(zip(points, radii)):
        t = points[min(k + 1, len(points) - 1)] - points[max(k - 1, 0)]; t = t / np.linalg.norm(t)
        a = np.cross(t, [.3, .1, 1] if abs(t[1]) > .5 else [0, 1, 0]); a /= np.linalg.norm(a); b = np.cross(t, a)
        for j in range(sides + 1):
            n = a * math.cos(j / sides * math.tau) + b * math.sin(j / sides * math.tau)
            P.append(p + n * r); N.append(n); U.append((j / sides, p[1]))
            if k and j:
                i = len(P) - 1; I += [i, i - 1, i - sides - 1, i - 1, i - sides - 2, i - sides - 1]
    return [np.array(P, 'f4'), np.array(N, 'f4'), np.array(U, 'f4'), np.array(I, 'u4')]

def join(parts):
    o, out = 0, [[], [], [], []]
    for p in parts:
        for a, b in zip(out, p): a.append(b)
        out[3][-1] = p[3] + o; o += len(p[0])
    return [np.concatenate(a) for a in out]

def birch(seed):
    """A silver birch, 16 m tall: steep limbs that end in thin, hanging twigs."""
    R = np.random.default_rng(seed); limbs, twigs, leaves = [], [], []
    def walk(p, d, length, r, steps, lift, wobble):
        pts, rad = [p], [r]
        for i in range(steps):
            d = d + R.normal(0, wobble, 3) + [0, lift, 0]; d /= np.linalg.norm(d)
            p = p + d * length / steps; pts.append(p); rad.append(r * (1 - .85 * (i + 1) / steps))
        return pts, rad, d
    H = 16.
    pts, rad, _ = walk(np.zeros(3), np.array([0, 1., 0]), H * .97, .115, 14, .12, .035)
    trunk = tube(pts, rad, 10)
    at = lambda y: (lambda k, f: pts[k] + (pts[k + 1] - pts[k]) * f)(min(int(y), 13), min(1, y - min(int(y), 13)))
    for i in range(74):
        t = (i + R.random()) / 74; y = .2 + .78 * t; a = i * 2.4 + R.normal(0, .3)
        reach = (2.5 * math.sin(math.pi * (.2 + .76 * t)) ** .8 + .25) * R.uniform(.7, 1.15)
        d = np.array([math.cos(a), R.uniform(.7, 1.3) + t, math.sin(a)]); d /= np.linalg.norm(d)
        lp, lr, _ = walk(at(y * 14), d, reach * 1.25, .012 + .02 * (1 - t), 7, -.05, .1)
        limbs.append(tube(lp, lr, 4))
        for k in range(1, 8):
            for _ in range(4 if k > 2 else 2):
                e = R.normal(0, 1, 3) + (lp[k] - lp[0]) * .8; e[1] = R.uniform(-.2, .7); e /= np.linalg.norm(e)
                tp, tr, _ = walk(lp[k], e, R.uniform(.5, 1.1), .0045, 7, -.24, .13)
                twigs.append(tube(tp, tr, 3))
                for q in range(1, 8):
                    for _ in range(8):
                        c = tp[q] + R.normal(0, .035, 3); n = R.normal(0, 1, 3) + [0, .9, 0]; n /= np.linalg.norm(n)
                        down = np.cross(n, R.normal(0, 1, 3)); down[1] -= .5; down /= np.linalg.norm(down); s = np.cross(n, down); w = R.uniform(.02, .032)
                        o = [(0, -1.25, 0), (-.72, -.35, .16), (0, -.3, 0), (.72, -.35, .16), (-.45, .7, .1), (0, 1.25, -.1), (.45, .7, .1)]
                        shade = R.random()
                        leaves.append([np.array([c + (s * x + down * z + n * h) * w for x, z, h in o], 'f4'), np.repeat([n], 7, 0).astype('f4'),
                                       np.array([(.5 + x * .5 + math.floor(shade * 4) * 2, .5 + z * .4) for x, z, h in o], 'f4'), np.array([0, 1, 2, 0, 2, 3, 1, 4, 2, 4, 5, 2, 2, 5, 6, 2, 6, 3], 'u4')])
    return join(leaves), join(twigs), [trunk, join(limbs)]

def frames(P, k, seed=1):
    """Splits points into k boughs. Each gets a middle, a long axis, a side axis, and a bend."""
    R = np.random.default_rng(seed); S = P[R.choice(len(P), min(len(P), 45000), False)]
    C, _ = kmeans2(S, k, 12, minit='points', seed=seed)
    _, l = cKDTree(C).query(P, workers=2)
    o = np.argsort(l, kind='stable'); cut = np.searchsorted(l[o], np.arange(k + 1)); out = []
    for i in range(k):
        q = o[cut[i]:cut[i + 1]]
        if len(q) < 60: continue
        X = P[q]; m = X.mean(0); w, V = np.linalg.eigh(np.cov((X - m).T)); a, b, n = V[:, 2], V[:, 1], V[:, 0]
        away = m * [1, 0, 1] + [0, .25 * np.linalg.norm(m[[0, 2]]) + .05, 0]
        if a @ away < 0: a = -a
        if n[1] < 0: n = -n
        b = np.cross(n, a); L = (X - m) @ np.c_[a, b, n]
        lo, hi = np.percentile(L, 1, 0), np.percentile(L, 99, 0); mid, half = (lo + hi) / 2, (hi - lo) / 2 * 1.22
        x = (L[:, 0] - mid[0]) / half[0]; bend = np.polyfit(x, L[:, 2] - mid[2], 2)[0] if len(q) > 200 else 0
        out.append(dict(c=(m + np.c_[a, b, n] @ mid), a=a * half[0], b=b * half[1], n=n * half[2], bend=float(np.clip(bend, -.3, .3)), many=len(q), ids=q))
    return out

def save(name, mesh):
    for k, v in zip(('pos', 'nor', 'uv', 'idx'), mesh): (OUT / f'{name}.{k}').write_bytes(np.ascontiguousarray(v, 'u4' if k == 'idx' else 'f4').tobytes())

def cut(mesh, f):
    """The triangles inside one bough's box."""
    M = np.c_[f['a'] / (f['a'] @ f['a']), f['b'] / (f['b'] @ f['b']), f['n'] / (f['n'] @ f['n'])]
    L = (mesh[0] - f['c']) @ M; ok = (np.abs(L[:, 0]) ** 2.6 + np.abs(L[:, 1]) ** 2.6 < 1) & (np.abs(L[:, 2]) < 1.3); T = mesh[3].reshape(-1, 3); T = T[ok[T].all(1)]
    if not len(T): return None
    u, i = np.unique(T, return_inverse=True)
    return [mesh[0][u], mesh[1][u], mesh[2][u], i.ravel().astype('u4')]

def run(name):
    meta = {}
    if name.startswith('birch'):
        leaves, twigs, wood = birch(3 + int(name[-1])); k, sheets = 720, 1
        sets = [('', join([leaves, [twigs[0], twigs[1], twigs[2] + [100, 0], twigs[3]]]))] + ([('bare', twigs)] if name == 'birch0' else [])
        F = frames(np.concatenate([leaves[0][::4], twigs[0][::3]]), k)
    else:
        asset, letter, k, sheets = SCANS[name]; leaf, wood = scan(asset, letter); F = frames(leaf[0], k); sets = [('', leaf)]
    save(f'{name}.wood', join(wood))
    many = np.array([f['many'] for f in F]); size = np.array([np.linalg.norm(f['a']) for f in F])
    meta = dict(sheets=sheets, frames=[[*f['c'], *f['a'], *f['b'], *(f['n']), f['bend']] for f in F], samples=[])
    if name in ('spruce2', 'pine0', 'birch0'):
        # The fullest boughs of typical size stand in for all the others.
        good = np.argsort(-many * (np.abs(size - np.median(size)) < np.percentile(np.abs(size - np.median(size)), 55)))[:40]
        pick = good[np.linspace(0, 27, 4).astype(int)]
        for kind, mesh in sets:
            for j, i in enumerate(pick):
                f, parts = F[i], [('leaf', cut(mesh, F[i])), ('wood', cut(join(wood[-1:] if name == 'birch0' else [w for w in wood if len(w[0]) < 30000]), F[i]))]
                for what, m in parts:
                    if m: save(f'{name}{kind}.s{j}.{what}', m)
                meta['samples'].append(dict(file=f'{name}{kind}.s{j}', wood=parts[1][1] is not None, frame=meta['frames'][i]))
    (OUT / f'{name}.json').write_text(json.dumps(meta, default=float))
    return name, len(F), int(np.median(many)), round(float(np.median(size)), 2)

if __name__ == '__main__':
    OUT.mkdir(exist_ok=True)
    with ProcessPoolExecutor(3) as e:
        for r in e.map(run, sys.argv[3:] or ['birch0', 'birch1', 'birch2', *SCANS]): print(*r, flush=True)
