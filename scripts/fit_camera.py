#!/usr/bin/env python3
"""Fit a three.js PerspectiveCamera to a reference photo from known points.

usage: python3 fit_camera.py points.json W H [--plane "name:u,v:axis=value" ...]

points.json:
{
  "params": {"tvY": 1.4},                      # optional unknowns solved together with the camera (initial guesses)
  "guess":  {"pos": [0, 1.2, 3], "yaw": 0, "pitch": -0.1, "roll": 0, "fov": 40},
  "points": [ {"name": "tv_tl", "world": [-0.72, "tvY+0.405", 0], "px": [300, 55]}, ... ]
}
World coordinates may be numbers or expressions of the params. The camera uses three.js conventions
(looks down -Z, Euler order YXZ). Prints the pose, per-point reprojection error, a three.js snippet, and
the world position of each --plane query: the pixel (u,v) back-projected onto the plane axis=value
(e.g. "console:330,640:y=0.45" puts the console's footprint centre on the stand top).
"""
import json, sys, math
import numpy as np
from scipy.optimize import least_squares

def R_of(yaw, pitch, roll):
    cy, sy = math.cos(yaw), math.sin(yaw); cp, sp = math.cos(pitch), math.sin(pitch); cr, sr = math.cos(roll), math.sin(roll)
    Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]); Rx = np.array([[1, 0, 0], [0, cp, -sp], [0, sp, cp]])
    Rz = np.array([[cr, -sr, 0], [sr, cr, 0], [0, 0, 1]])
    return Ry @ Rx @ Rz

def main():
    a = sys.argv[1:]
    cfg = json.load(open(a[0])); W, H = float(a[1]), float(a[2])
    planes = [a[i + 1] for i in range(len(a)) if a[i] == '--plane']
    pnames = list(cfg.get('params', {}).keys()); p0 = [cfg['params'][k] for k in pnames]
    g = cfg.get('guess', {}); x0 = list(g.get('pos', [0, 1.2, 3])) + [g.get('yaw', 0), g.get('pitch', 0), g.get('roll', 0), g.get('fov', 40)] + p0
    pts = cfg['points']; px = np.array([p['px'] for p in pts], float)
    fix_roll = cfg.get('fixRoll', False)

    def world(x):
        env = dict(zip(pnames, x[7:])); env.update(math=math)
        return np.array([[float(eval(str(c), {}, env)) for c in p['world']] for p in pts])

    def proj(x, P):
        cam = np.array(x[:3]); R = R_of(x[3], x[4], 0 if fix_roll else x[5]); f = (H / 2) / math.tan(math.radians(x[6]) / 2)
        v = (P - cam) @ R
        return np.stack([W / 2 + f * v[:, 0] / -v[:, 2], H / 2 - f * v[:, 1] / -v[:, 2]], -1)

    res = lambda x: (proj(x, world(x)) - px).ravel()
    r = least_squares(res, x0, x_scale='jac')
    x = r.x; e = np.abs(res(x)).reshape(-1, 2); err = np.hypot(e[:, 0], e[:, 1])
    roll = 0 if fix_roll else x[5]
    print('position', np.round(x[:3], 4).tolist())
    print('yaw %.4f pitch %.4f roll %.4f fovV %.2f' % (x[3], x[4], roll, x[6]))
    for k, v in zip(pnames, x[7:]): print('param', k, round(v, 4))
    for p, ee in zip(pts, err): print('  %-14s %5.1f px' % (p['name'], ee))
    print('max error %.1f px, mean %.1f px' % (err.max(), err.mean()))
    print('// three.js')
    print('camera.position.set(%.4f, %.4f, %.4f); camera.rotation.set(%.4f, %.4f, %.4f, "YXZ"); camera.fov = %.2f;' % (*x[:3], x[4], x[3], roll, x[6]))
    R = R_of(x[3], x[4], roll); f = (H / 2) / math.tan(math.radians(x[6]) / 2); cam = np.array(x[:3])
    for q in planes:
        name, uv, pl = q.split(':'); u, v = map(float, uv.split(',')); ax, val = pl.split('='); val = float(val)
        d = R @ np.array([(u - W / 2) / f, -(v - H / 2) / f, -1.0]); i = 'xyz'.index(ax)
        t = (val - cam[i]) / d[i]; print('plane %-14s' % name, np.round(cam + d * t, 4).tolist())

if __name__ == '__main__':
    main()
