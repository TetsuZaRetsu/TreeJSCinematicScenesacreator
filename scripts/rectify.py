#!/usr/bin/env python3
"""Cut a screen (or poster, picture, sign) out of a photo and flatten it.

usage: python3 rectify.py photo.png "x0,y0 x1,y1 x2,y2 x3,y3" W H out.png [--inset px] [--sharpen]
Corners clockwise from top-left, on the inner edge of the bezel/frame. Writes out.png (W x H, perspective
corrected, Lanczos) and out_flat.png with the photo's low-frequency glare/vignetting divided out (keeps the
picture, removes the room's light on the glass) - use whichever looks closer after your own reflections.
"""
import sys
import numpy as np
from PIL import Image, ImageFilter

def homography(src, dst):
    A = []
    for (x, y), (u, v) in zip(src, dst):
        A += [[x, y, 1, 0, 0, 0, -u * x, -u * y, -u], [0, 0, 0, x, y, 1, -v * x, -v * y, -v]]
    h = np.linalg.svd(np.array(A, float))[2][-1]
    return (h / h[-1]).reshape(3, 3)

def main():
    a = sys.argv[1:]
    img = Image.open(a[0]).convert('RGB'); q = [tuple(map(float, p.split(','))) for p in a[1].split()]
    W, H, out = int(a[2]), int(a[3]), a[4]
    inset = float(a[a.index('--inset') + 1]) if '--inset' in a else 0.0
    # map output rect -> photo quad (PIL wants output->input coefficients)
    dst = [(inset, inset), (W - inset, inset), (W - inset, H - inset), (inset, H - inset)]
    Hm = homography(dst, q); c = (Hm / Hm[2, 2]).ravel()[:8]
    sc = 2  # supersample then downsize for clean edges
    big = img.transform((W * sc, H * sc), Image.PERSPECTIVE, tuple(np.array([c[0] / sc, c[1] / sc, c[2], c[3] / sc, c[4] / sc, c[5], c[6] / sc, c[7] / sc])), Image.BICUBIC)
    res = big.resize((W, H), Image.LANCZOS)
    if '--sharpen' in a: res = res.filter(ImageFilter.UnsharpMask(radius=1.6, percent=70, threshold=2))
    res.save(out)
    arr = np.asarray(res).astype(float) / 255
    low = np.asarray(res.filter(ImageFilter.GaussianBlur(radius=max(W, H) / 6))).astype(float) / 255
    lum = lambda x: x[..., 0] * 0.2126 + x[..., 1] * 0.7152 + x[..., 2] * 0.0722
    gain = lum(low).mean() / np.maximum(lum(low), 1e-3)
    flat = np.clip(arr * (0.6 + 0.4 * gain[..., None]), 0, 1)
    Image.fromarray((flat * 255).astype(np.uint8)).save(out.rsplit('.', 1)[0] + '_flat.png')
    print('wrote', out, res.size)

if __name__ == '__main__':
    main()
