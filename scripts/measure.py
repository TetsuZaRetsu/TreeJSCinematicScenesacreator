#!/usr/bin/env python3
"""Zone means and luminance percentiles, reference vs render.
usage: python3 measure.py ref.png render.png zones.json
zones.json: {"wall_left": [x0,y0,x1,y1], ...}  (pixel boxes in the reference's size); 'frame' is added.
Change values by the printed ratios, re-measure after each change.
"""
import sys, json
import numpy as np
from PIL import Image
a = np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(float)
b = np.asarray(Image.open(sys.argv[2]).convert('RGB').resize((a.shape[1], a.shape[0]), Image.LANCZOS)).astype(float)
Z = json.load(open(sys.argv[3])); Z['frame'] = [0, 0, a.shape[1], a.shape[0]]
lum = lambda x: x[..., 0] * 0.2126 + x[..., 1] * 0.7152 + x[..., 2] * 0.0722
for k, (x0, y0, x1, y1) in Z.items():
    ra = a[y0:y1, x0:x1].reshape(-1, 3).mean(0); rb = b[y0:y1, x0:x1].reshape(-1, 3).mean(0)
    print(f'{k:16s} ref {ra.round(0)} render {rb.round(0)} ratio {(ra / np.maximum(rb, 1)).round(2)}')
for n, x in (('ref', a), ('render', b)):
    L = lum(x); s = (x.max(-1) - x.min(-1)) / np.maximum(x.max(-1), 1)
    print(n, 'p1/p5/p50/p95/p99', np.percentile(L, [1, 5, 50, 95, 99]).round(0), 'sat', s.mean().round(3))
