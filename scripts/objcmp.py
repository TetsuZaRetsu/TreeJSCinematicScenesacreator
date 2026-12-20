#!/usr/bin/env python3
"""Per-object comparison: reference crop | render crop | difference, plus numbers.

usage: python3 objcmp.py ref.png render.png x0 y0 x1 y1 out.jpg [--pad 0.2] [--scale 3]
       python3 objcmp.py ref.png render.png --objects objects.json outdir/   (every object in the list)
       python3 objcmp.py ref.png render.png --overlay out.jpg               (50 % overlay of the whole frame)
Prints for each crop: mean RGB ref/render and ratio, edge-structure similarity (0..1, from gradient
orientation agreement - sensitive to shape and silhouette, not to exposure), and a luminance correlation.
Look at the image; the numbers only say where to look harder.
"""
import sys, json, os
import numpy as np
from PIL import Image, ImageDraw

def load(p, size=None):
    im = Image.open(p).convert('RGB')
    return im.resize(size, Image.LANCZOS) if size and im.size != size else im

def grads(x):
    L = x[..., 0] * 0.2126 + x[..., 1] * 0.7152 + x[..., 2] * 0.0722
    gx = np.zeros_like(L); gy = np.zeros_like(L)
    gx[:, 1:-1] = L[:, 2:] - L[:, :-2]; gy[1:-1] = L[2:] - L[:-2]
    return L, gx, gy

def blur(x, r):
    # separable box blur x2 (~gaussian): removes film grain / noise so the score follows shapes, not texture
    for _ in range(2):
        k = 2 * r + 1
        c = np.cumsum(np.pad(x, ((r + 1, r), (0, 0), (0, 0)), mode='edge'), 0); x = (c[k:] - c[:-k]) / k
        c = np.cumsum(np.pad(x, ((0, 0), (r + 1, r), (0, 0)), mode='edge'), 1); x = (c[:, k:] - c[:, :-k]) / k
    return x

def score(a, b):
    r = max(1, int(round(min(a.shape[:2]) / 60)))
    a, b = blur(a, r), blur(b, r)
    La, ax, ay = grads(a); Lb, bx, by = grads(b)
    ma, mb = np.hypot(ax, ay), np.hypot(bx, by)
    w = np.maximum(ma, mb); w = w * (w > np.percentile(w, 75))
    cos = (ax * bx + ay * by) / np.maximum(ma * mb, 1e-6)
    edge = float((np.clip(cos, 0, 1) * np.minimum(ma, mb) / np.maximum(w, 1e-6) * (w > 0)).sum() / max((w > 0).sum(), 1))
    corr = float(np.corrcoef(La.ravel(), Lb.ravel())[0, 1])
    return edge, corr

def crop_cmp(A, B, box, out, pad=0.2, scale=3, name=''):
    x0, y0, x1, y1 = box; w, h = x1 - x0, y1 - y0
    bx = (max(0, int(x0 - w * pad)), max(0, int(y0 - h * pad)), min(A.width, int(x1 + w * pad)), min(A.height, int(y1 + h * pad)))
    a, b = A.crop(bx), B.crop(bx)
    fa, fb = np.asarray(a).astype(float) / 255, np.asarray(b).astype(float) / 255
    d = np.clip(np.abs(fa - fb) * 3, 0, 1)
    edge, corr = score(fa, fb)
    ma, mb = fa.reshape(-1, 3).mean(0) * 255, fb.reshape(-1, 3).mean(0) * 255
    S = (a.width * scale, a.height * scale)
    o = Image.new('RGB', (S[0] * 3 + 8, S[1] + 22), (20, 20, 20))
    for i, im in enumerate([a, b, Image.fromarray((d * 255).astype(np.uint8))]):
        o.paste(im.resize(S, Image.LANCZOS), (i * (S[0] + 4), 22))
    dr = ImageDraw.Draw(o); dr.text((4, 4), f'{name} reference | render | diff x3   edge {edge:.2f} corr {corr:.2f}', fill=(255, 230, 0))
    o.save(out, quality=90)
    print(f'{name:14s} edge {edge:.2f} corr {corr:.2f} ref {ma.round(0)} render {mb.round(0)} ratio {(ma / np.maximum(mb, 1)).round(2)}')
    return edge, corr

def main():
    a = sys.argv[1:]
    A = load(a[0]); B = load(a[1], A.size)
    if a[2] == '--overlay':
        Image.blend(A, B, 0.5).save(a[3], quality=90); print('wrote', a[3]); return
    if a[2] == '--objects':
        objs = json.load(open(a[3])); od = a[4]; os.makedirs(od, exist_ok=True)
        for ob in objs: crop_cmp(A, B, ob['box'], os.path.join(od, ob['name'] + '.jpg'), name=ob['name'])
        return
    box = list(map(float, a[2:6])); out = a[6]
    pad = float(a[a.index('--pad') + 1]) if '--pad' in a else 0.2; scale = int(a[a.index('--scale') + 1]) if '--scale' in a else 3
    crop_cmp(A, B, box, out, pad, scale, os.path.basename(out).rsplit('.', 1)[0])

if __name__ == '__main__':
    main()
