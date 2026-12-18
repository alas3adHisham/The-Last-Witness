#!/usr/bin/env python3
"""The Last Witness asset pipeline.

Turns the supplied LevelUp IRL art (high-resolution stills and aligned v1.1 layers) into game-ready
16-bit style assets, and generates every missing asset procedurally: four-direction walk cycles,
combat pose strips, portraits, enemies, tiles, close-up backgrounds, spell effects and UI.

Inputs : source-material/assets/... (extracted from the supplied ZIPs; not part of the public build)
Outputs: public/assets/...           (committed, so the game builds without Python)

Run:  python3 tools/build_assets.py [--preview DIR]
Requires Pillow and numpy.
"""
import json, math, os, random, shutil, sys, colorsys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageOps

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'source-material' / 'assets'
OUT = ROOT / 'public' / 'assets'
STILLS = SRC / 'LEVELUP_IRL_Art_and_Project_Pack_v1' / '01_Starter_Heroes'
LAYERS = SRC / 'LEVELUP_IRL_Aligned_Character_Layers_v1.1' / '01_Canonical_Assets'
PREVIEW = sys.argv[sys.argv.index('--preview') + 1] if '--preview' in sys.argv else None
OUTLINE = (20, 12, 28, 255)
manifest = {'closeups': {}, 'portraits': [], 'sprites': [], 'tiles': [], 'backgrounds': [], 'fx': {}, 'ui': [], 'spriteSize': 48}
HIRES = {}  # key -> high-resolution front-view figure (RGBA); map sprites are built from these


def out(rel):
    p = OUT / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    return p


# --------------------------------------------------------------------------- image helpers
def bbox_crop(im, pad=0):
    a = np.array(im)[..., 3]
    ys, xs = np.where(a > 24)
    return im.crop((max(0, xs.min() - pad), max(0, ys.min() - pad), xs.max() + 1 + pad, ys.max() + 1 + pad))


def pixelize(im, height, colors=40, outline=True):
    """Downscale a smooth still to a crisp limited-palette sprite of the given height."""
    im = bbox_crop(im.convert('RGBA'))
    w = max(1, round(im.width * height / im.height))
    # premultiplied box downscale avoids dark fringes
    arr = np.array(im).astype(np.float32) / 255
    arr[..., :3] *= arr[..., 3:4]
    pm = Image.fromarray((arr * 255).astype(np.uint8), 'RGBA').resize((w, height), Image.BOX)
    a = np.array(pm).astype(np.float32)
    alpha = a[..., 3:4] / 255
    rgb = np.where(alpha > 0, a[..., :3] / np.maximum(alpha, 1e-6), 0)
    solid = (alpha[..., 0] > 0.5)
    rgb_img = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), 'RGB')
    q = rgb_img.quantize(colors=colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert('RGB')
    res = np.dstack([np.array(q), (solid * 255).astype(np.uint8)])
    img = Image.fromarray(res, 'RGBA')
    return add_outline(img) if outline else img


def add_outline(img, color=OUTLINE):
    img = ImageOps.expand(img, 1, (0, 0, 0, 0))
    a = np.array(img)
    solid = a[..., 3] > 0
    n = np.zeros_like(solid)
    n[1:, :] |= solid[:-1, :]; n[:-1, :] |= solid[1:, :]; n[:, 1:] |= solid[:, :-1]; n[:, :-1] |= solid[:, 1:]
    edge = n & ~solid
    a[edge] = color
    return Image.fromarray(a, 'RGBA')


def hsv_shift(img, rules):
    """rules: list of (hue_lo, hue_hi, sat_min, fn(h,s,v)->(h,s,v)). Hue in degrees."""
    a = np.array(img.convert('RGBA')).astype(np.float32) / 255
    rgb = a[..., :3]
    mx = rgb.max(-1); mn = rgb.min(-1); d = mx - mn
    h = np.zeros_like(mx)
    m = d > 1e-6
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    hr = ((g - b) / np.where(m, d, 1)) % 6
    hg = (b - r) / np.where(m, d, 1) + 2
    hb = (r - g) / np.where(m, d, 1) + 4
    h = np.where(mx == r, hr, np.where(mx == g, hg, hb)) * 60
    h = np.where(m, h, 0)
    s = np.where(mx > 0, d / np.maximum(mx, 1e-6), 0)
    v = mx
    H, S, V = h.copy(), s.copy(), v.copy()
    for lo, hi, smin, fn in rules:
        if lo <= hi:
            sel = (h >= lo) & (h <= hi)
        else:
            sel = (h >= lo) | (h <= hi)
        sel &= (s >= smin) & (a[..., 3] > 0)
        nh, ns, nv = fn(h[sel], s[sel], v[sel])
        H[sel], S[sel], V[sel] = nh % 360, np.clip(ns, 0, 1), np.clip(nv, 0, 1)
    # hsv -> rgb
    c = V * S; x = c * (1 - np.abs((H / 60) % 2 - 1)); mm = V - c
    z = np.zeros_like(H)
    seg = (H // 60).astype(int) % 6
    rr = np.choose(seg, [c, x, z, z, x, c]); gg = np.choose(seg, [x, c, c, x, z, z]); bb = np.choose(seg, [z, z, x, c, c, x])
    outa = np.dstack([rr + mm, gg + mm, bb + mm, a[..., 3]])
    return Image.fromarray((np.clip(outa, 0, 1) * 255).astype(np.uint8), 'RGBA')


def to_hue(target, sat=None, val=1.0):
    return lambda h, s, v: (np.full_like(h, target), s if sat is None else s * 0 + sat, v * val)


def desat(f=0.2, val=1.0):
    return lambda h, s, v: (h, s * f, v * val)


def pose_strip(fig, cw, ch):
    """Combat pose strip: idle, windup, strike, hurt. Figure faces RIGHT. Feet anchored at the bottom."""
    frames = []
    def place(img, dx=0, dy=0):
        c = Image.new('RGBA', (cw, ch), (0, 0, 0, 0))
        c.alpha_composite(img, (max(0, min(cw - img.width, (cw - img.width) // 2 + dx)), ch - img.height - 2 + dy))
        return c
    frames.append(place(fig))
    # windup: lean back (shear) and crouch
    wind = fig.transform(fig.size, Image.AFFINE, (1, 0.12, -0.12 * fig.height, 0, 1, 0), Image.NEAREST)
    wind = wind.resize((fig.width, int(fig.height * 0.96)), Image.NEAREST)
    frames.append(place(wind, -6, 0))
    # strike: lean forward hard
    strike = fig.transform(fig.size, Image.AFFINE, (1, -0.22, 0.22 * fig.height * 0.5, 0, 1, 0), Image.NEAREST)
    frames.append(place(strike, 10, 0))
    # hurt: recoil back, slight rotation, flashed
    hurt = fig.rotate(-7, resample=Image.NEAREST, expand=True, center=(fig.width // 2, fig.height))
    hurt = bbox_crop(hurt)
    ha = np.array(hurt).astype(np.int32)
    ha[..., 0] = np.minimum(255, ha[..., 0] + 70); ha[..., 1] = np.minimum(255, ha[..., 1] + 25); ha[..., 2] = np.minimum(255, ha[..., 2] + 25)
    frames.append(place(Image.fromarray(ha.astype(np.uint8), 'RGBA'), -8, 0))
    strip = Image.new('RGBA', (cw * len(frames), ch), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        strip.alpha_composite(f, (i * cw, 0))
    return strip


CW, CH = 128, 136  # close-up frame


def save_closeup(key, fig):
    """fig faces right; saves pose strip + records metadata"""
    if fig.height > CH - 4:
        fig = fig.resize((round(fig.width * (CH - 4) / fig.height), CH - 4), Image.NEAREST)
    cw = max(CW, fig.width + 24)
    strip = pose_strip(fig, cw, CH)
    strip.save(out(f'closeups/{key}.png'))
    manifest['closeups'][key] = {'w': cw, 'h': CH}


def save_portrait(key, img, box):
    """box = (x0,y0,x1,y1) fraction of the figure bbox for the head crop."""
    if max(box) > 1:  # absolute pixel box on the raw 256x320 layer canvas
        im = img.convert('RGBA'); x0, y0, x1, y1 = box
    else:
        im = bbox_crop(img.convert('RGBA'))
        W, H = im.size
        x0, y0, x1, y1 = [round(v) for v in (box[0] * W, box[1] * H, box[2] * W, box[3] * H)]
    side = max(x1 - x0, y1 - y0)
    cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    crop = im.crop((cx - side // 2, cy - side // 2, cx + side // 2, cy + side // 2))
    p = pixelize_square(crop, 78, colors=48)
    frame = Image.new('RGBA', (80, 80), (0, 0, 0, 0))
    frame.alpha_composite(p, (1, 1))
    frame.save(out(f'portraits/{key}.png'))
    manifest['portraits'].append(key)


def pixelize_square(im, size, colors=36):
    arr = np.array(im.convert('RGBA')).astype(np.float32) / 255
    arr[..., :3] *= arr[..., 3:4]
    pm = Image.fromarray((arr * 255).astype(np.uint8), 'RGBA').resize((size, size), Image.BOX)
    a = np.array(pm).astype(np.float32)
    alpha = a[..., 3:4] / 255
    rgb = np.where(alpha > 0, a[..., :3] / np.maximum(alpha, 1e-6), 0)
    q = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), 'RGB').quantize(colors=colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert('RGB')
    return Image.fromarray(np.dstack([np.array(q), ((alpha[..., 0] > 0.5) * 255).astype(np.uint8)]), 'RGBA')


# --------------------------------------------------------------------------- 1. heroes from the stills
# Identity checked against 02_Concept_Boards/hero_lineup.png: the mage_* and ranger_* files are
# swapped (mage_female.png shows the male mage, ranger_male.png shows the blonde female ranger).
STILL_MAP = {
    'lead_m': ('warrior_male.png', (0.30, 0.0, 0.70, 0.30)),
    'lead_f': ('warrior_female.png', (0.25, 0.0, 0.72, 0.30)),
    'nera': ('ranger_male.png', (0.22, 0.0, 0.66, 0.30)),
    'orren': ('mage_female.png', (0.22, 0.0, 0.62, 0.27)),
    'sela': ('monk_female.png', (0.18, 0.0, 0.72, 0.27)),
}
still_figs = {}


def heroes_from_stills():
    for key, (fname, pbox) in STILL_MAP.items():
        src = Image.open(STILLS / fname).convert('RGBA')
        fig = pixelize(src, 124, colors=44)
        still_figs[key] = fig
        HIRES[key] = src
        save_closeup(key, fig)
        save_portrait(key, src, pbox)


# --------------------------------------------------------------------------- 2. composed characters (aligned v1.1 layers)
def layer(kind, name):
    return Image.open(LAYERS / kind / f'{name}.png').convert('RGBA')


# Recolour rules are applied PER LAYER (outfit, hair) so faces and skin are never touched.
CAPE = (338, 8, 0.6)        # red capes / sashes
BLUE = (195, 275, 0.2)      # mage robes
GREEN = (55, 150, 0.25)     # ranger cloth
GOLD = (36, 56, 0.45)       # trims


def rule(rng, fn):
    return (rng[0], rng[1], rng[2], fn)


def compose(outfit=None, body=None, face=None, hair=None, outfit_fx=None, hair_fx=None):
    c = Image.new('RGBA', (256, 320), (0, 0, 0, 0))
    if body: c.alpha_composite(layer('Body', body))
    if outfit:
        o = layer('Outfits', outfit)
        c.alpha_composite(hsv_shift(o, outfit_fx) if outfit_fx else o)
    if face: c.alpha_composite(layer('Face', face))
    if hair:
        h = layer('Hair', hair)
        c.alpha_composite(hsv_shift(h, hair_fx) if hair_fx else h)
    return c


def paint(img, fn):
    d = ImageDraw.Draw(img)
    fn(d)
    return img


# head anchors on the 256x320 canvas (alignment_manifest.json): head at (85,37) size 89x91, hair top y=19
def helmet(color, crest=None, visor=True, eye=None):
    def f(d):
        hx, hy = 82, 20
        d.ellipse((hx, hy, hx + 95, hy + 78), fill=color, outline=OUTLINE[:3], width=3)
        d.rectangle((hx - 2, hy + 52, hx + 97, hy + 64), fill=tuple(max(0, c - 40) for c in color), outline=OUTLINE[:3], width=3)
        if visor:
            d.rectangle((hx + 22, hy + 66, hx + 74, hy + 76), fill=(30, 22, 30), outline=OUTLINE[:3], width=2)
        if crest:
            d.polygon([(hx + 40, hy - 18), (hx + 56, hy - 18), (hx + 52, hy + 8), (hx + 44, hy + 8)], fill=crest, outline=OUTLINE[:3])
        if eye:
            d.ellipse((hx + 38, hy + 22, hx + 58, hy + 38), fill=eye, outline=OUTLINE[:3], width=2)
            d.ellipse((hx + 45, hy + 27, hx + 51, hy + 33), fill=(30, 10, 40))
    return f


def hood(color, shadow=(25, 18, 30)):
    def f(d):
        dk = tuple(max(0, c - 40) for c in color)
        d.polygon([(76, 150), (72, 70), (90, 28), (128, 14), (166, 28), (184, 70), (180, 150), (160, 140), (162, 80), (128, 60), (94, 80), (96, 140)], fill=color, outline=OUTLINE[:3])
        d.line((94, 80, 128, 62, 162, 80), fill=dk, width=5)
        d.polygon([(118, 14), (128, 0), (138, 14)], fill=color, outline=OUTLINE[:3])
    return f


def spear_overlay(x, y0, y1, head=(200, 205, 215)):
    def f(d):
        d.line((x, y0, x, y1), fill=(110, 70, 40), width=6)
        d.line((x, y0, x, y1), fill=OUTLINE[:3], width=1)
        d.polygon([(x - 9, y0 + 4), (x, y0 - 26), (x + 9, y0 + 4)], fill=head, outline=OUTLINE[:3])
    return f


def staff_overlay(x, y0, y1, gem):
    def f(d):
        d.line((x, y0, x, y1), fill=(120, 80, 40), width=7)
        d.ellipse((x - 13, y0 - 26, x + 13, y0), fill=gem, outline=OUTLINE[:3], width=3)
        d.ellipse((x - 5, y0 - 18, x + 1, y0 - 12), fill=(255, 255, 255))
    return f


def bow_overlay(x, y0, y1):
    def f(d):
        d.arc((x - 30, y0, x + 30, y1), 270, 90, fill=(120, 78, 40), width=7)
        d.line((x, y0 + 2, x, y1 - 2), fill=(230, 230, 210), width=1)
    return f


def dagger_overlay(x, y):
    def f(d):
        d.polygon([(x, y), (x + 8, y - 34), (x + 14, y)], fill=(205, 210, 220), outline=OUTLINE[:3])
        d.rectangle((x - 4, y, x + 18, y + 5), fill=(150, 110, 40), outline=OUTLINE[:3])
    return f


def horse(color, mane, w=240, h=170):
    """A side-view horse, facing right, drawn with polygons. Returns RGBA w x h."""
    img = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    dark = tuple(max(0, c - 45) for c in color)
    o = OUTLINE[:3]
    # far legs
    for lx in (54, 156):
        d.polygon([(lx, 96), (lx + 20, 96), (lx + 16, 158), (lx + 4, 158)], fill=dark, outline=o)
    # body
    d.ellipse((30, 50, 200, 120), fill=color, outline=o, width=4)
    # neck + head
    d.polygon([(165, 70), (195, 20), (215, 16), (236, 40), (228, 52), (205, 46), (190, 92)], fill=color, outline=o)
    d.ellipse((205, 22, 238, 54), fill=color, outline=o, width=3)
    d.ellipse((214, 30, 220, 36), fill=o)
    # mane + tail
    d.polygon([(168, 66), (194, 16), (203, 20), (180, 78)], fill=mane, outline=o)
    d.polygon([(34, 70), (6, 96), (12, 130), (36, 92)], fill=mane, outline=o)
    # near legs
    for lx in (70, 172):
        d.polygon([(lx, 98), (lx + 24, 98), (lx + 19, 154), (lx + 5, 154)], fill=color, outline=o)
        d.rectangle((lx + 3, 150, lx + 21, 164), fill=(50, 40, 35), outline=o, width=2)
    # saddle
    d.rounded_rectangle((90, 48, 140, 70), 6, fill=(60, 80, 150), outline=o, width=3)
    return img


def shield_overlay(cx, cy, r, face, rim=(200, 170, 70), emblem=None):
    """Round shield held on the figure's right side of the canvas (its left arm)."""
    def f(d):
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=rim, outline=OUTLINE[:3], width=4)
        d.ellipse((cx - r + 8, cy - r + 8, cx + r - 8, cy + r - 8), fill=face, outline=OUTLINE[:3], width=2)
        if emblem: d.ellipse((cx - 9, cy - 9, cx + 9, cy + 9), fill=emblem, outline=OUTLINE[:3], width=2)
    return f


def cone_helmet(color, plume=None):
    def f(d):
        hx, hy = 82, 18
        d.polygon([(hx + 2, hy + 62), (hx + 47, hy - 26), (hx + 93, hy + 62)], fill=color, outline=OUTLINE[:3])
        d.rectangle((hx - 2, hy + 52, hx + 97, hy + 66), fill=tuple(max(0, c - 45) for c in color), outline=OUTLINE[:3], width=3)
        d.line((hx + 47, hy - 24, hx + 47, hy + 52), fill=tuple(min(255, c + 40) for c in color), width=4)
        if plume: d.polygon([(hx + 47, hy - 26), (hx + 70, hy - 50), (hx + 60, hy - 14)], fill=plume, outline=OUTLINE[:3])
    return f


def mask_band(color=(50, 46, 52)):
    def f(d):
        d.rectangle((92, 78, 166, 96), fill=color, outline=OUTLINE[:3], width=2)
    return f


def straw_hat(d):
    d.ellipse((50, 22, 206, 58), fill=(222, 190, 104), outline=OUTLINE[:3], width=3)
    d.ellipse((92, 4, 164, 44), fill=(230, 200, 118), outline=OUTLINE[:3], width=3)
    d.rectangle((94, 30, 162, 38), fill=(170, 60, 40))


def cap(color):
    def f(d):
        d.chord((84, 4, 172, 70), 180, 360, fill=color, outline=OUTLINE[:3], width=3)
        d.rectangle((80, 34, 176, 42), fill=tuple(max(0, c - 30) for c in color), outline=OUTLINE[:3], width=2)
    return f


def apron(d):
    d.rounded_rectangle((98, 140, 158, 262), 10, fill=(246, 244, 236), outline=OUTLINE[:3], width=3)
    d.line((98, 150, 80, 120), fill=(246, 244, 236), width=6); d.line((158, 150, 176, 120), fill=(246, 244, 236), width=6)


def chef_hat(d):
    d.ellipse((92, -2, 164, 44), fill=(250, 250, 245), outline=OUTLINE[:3], width=3)
    d.rectangle((100, 26, 156, 46), fill=(250, 250, 245), outline=OUTLINE[:3], width=3)


HEADBOX = (62, 18, 196, 152)  # head region on the layer canvas (head at 85,37 size 89x91)


def composed_characters():
    def keep(key, fig):
        HIRES[key] = fig
        return fig

    # Brann: Bellford courier on horseback. Warrior outfit recoloured to Bellford blue, black spiky hair.
    rider = compose('male_warrior', face='male_face_04', hair='male_hair_04', outfit_fx=[rule(CAPE, to_hue(222, 0.6, 0.9))])  # red cape -> Bellford blue
    paint(rider, spear_overlay(214, 40, 300))
    upper = rider.crop((40, 0, 256, 200))
    upper = upper.resize((int(upper.width * 0.78), int(upper.height * 0.78)), Image.LANCZOS)
    hz = horse((140, 92, 56), (60, 40, 30))
    hz = hz.resize((int(hz.width * 1.3), int(hz.height * 1.3)), Image.LANCZOS)
    mount = Image.new('RGBA', (340, 340), (0, 0, 0, 0))
    mount.alpha_composite(hz, (10, 340 - hz.height))
    mount.alpha_composite(upper, (70, 340 - hz.height - upper.height + 70))
    keep('brann', mount)
    save_closeup('brann', pixelize(mount, 128, colors=44))
    save_portrait('brann', compose('male_warrior', face='male_face_04', hair='male_hair_04', outfit_fx=[rule(CAPE, to_hue(222, 0.6, 0.9))]), HEADBOX)

    # Ivo: ferry scout. Ranger outfit in river teal, sandy short hair, dagger.
    ivo = compose('male_ranger', face='male_face_02', hair='male_hair_05', outfit_fx=[rule(GREEN, to_hue(180, 0.55, 0.9))])
    paint(ivo, dagger_overlay(190, 220))
    keep('ivo', ivo)
    save_closeup('ivo', pixelize(ivo, 120))
    save_portrait('ivo', ivo, HEADBOX)

    # Tala: armored axe guard (future chapter).
    tala = compose('female_warrior', face='female_face_06', hair='female_hair_04', outfit_fx=[rule(CAPE, to_hue(30, 0.5, 0.6))])
    paint(tala, helmet((170, 175, 185), crest=(200, 60, 40), visor=False))
    keep('tala', tala)
    save_closeup('tala', pixelize(tala, 120))
    save_portrait('tala', tala, HEADBOX)

    # Venn: winged flanker (future chapter).
    venn = compose('male_monk', face='male_face_03', hair='male_hair_02')
    wings = Image.new('RGBA', (256, 320), (0, 0, 0, 0))
    wd = ImageDraw.Draw(wings)
    for side in (-1, 1):
        pts = [(128, 120), (128 + side * 120, 40), (128 + side * 126, 120), (128 + side * 100, 200)]
        wd.polygon(pts, fill=(235, 238, 245), outline=OUTLINE[:3])
        for k in range(4):
            wd.line((128 + side * (40 + k * 20), 100 + k * 10, 128 + side * (90 + k * 8), 170 + k * 6), fill=(180, 190, 210), width=3)
    wings.alpha_composite(venn)
    keep('venn', wings)
    save_closeup('venn', pixelize(wings, 124))
    save_portrait('venn', venn, HEADBOX)

    # ---- Veyran Empire. Shared crimson team colour, but every type has its own silhouette and main colour:
    # soldier = steel helmet + round shield; spearman = bronze cone helmet + long spear;
    # archer = crimson hood + bow; hunter = dark green cloak, face mask, dagger.
    def veyran(outfit, hairname='male_hair_01', facename='male_face_01'):
        return compose(outfit, face=facename, hair=hairname, outfit_fx=[rule(CAPE, to_hue(355, 0.85, 0.75)), rule(GREEN, to_hue(355, 0.7, 0.55)), rule(BLUE, to_hue(0, 0.1, 0.35))])
    soldier = veyran('male_warrior')
    paint(soldier, helmet((172, 178, 190), crest=(190, 30, 40)))
    paint(soldier, shield_overlay(70, 186, 40, (170, 28, 36), emblem=(230, 190, 80)))
    keep('soldier', soldier)
    save_closeup('soldier', pixelize(soldier, 118)); save_portrait('soldier', soldier, HEADBOX)

    spear = veyran('male_warrior', facename='male_face_03')
    paint(spear, cone_helmet((176, 124, 56), plume=(190, 30, 40)))
    paint(spear, spear_overlay(214, 30, 310))
    keep('spearman', spear)
    save_closeup('spearman', pixelize(spear, 122))

    archer = veyran('male_ranger', facename='male_face_05')
    paint(archer, hood((150, 26, 40)))
    paint(archer, bow_overlay(206, 110, 270))
    keep('archer', archer)
    save_closeup('archer', pixelize(archer, 118)); save_portrait('archer', archer, HEADBOX)

    hunter = compose('female_ranger', face='female_face_02', hair='female_hair_03',
                     outfit_fx=[rule(GREEN, to_hue(105, 0.5, 0.42)), rule(CAPE, to_hue(355, 0.85, 0.75)), rule(GOLD, to_hue(30, 0.5, 0.5))])
    paint(hunter, mask_band())
    paint(hunter, dagger_overlay(186, 214))
    paint(hunter, dagger_overlay(52, 214))
    keep('hunter', hunter)
    save_closeup('hunter', pixelize(hunter, 118)); save_portrait('hunter', hunter, HEADBOX)

    pell = compose('male_warrior', face='male_face_05', hair='male_hair_03', outfit_fx=[rule(CAPE, to_hue(30, 0.35, 0.55))])  # deserter: faded brown, no helmet
    keep('pell', pell)
    save_portrait('pell', pell, HEADBOX)

    # ---- The Order of the Open Eye: acolytes in white and gold, wardens in dark iron, the Extractor in violet.
    def order(outfit, face, hairn, fx=None):
        return compose(outfit, face=face, hair=hairn, outfit_fx=fx or [rule(BLUE, desat(0.06, 1.6)), rule(CAPE, to_hue(275, 0.5, 0.8)), rule(GREEN, desat(0.08, 1.4))])
    acolyte = order('male_mage', 'male_face_06', 'male_hair_06')
    paint(acolyte, hood((238, 234, 222)))
    paint(acolyte, staff_overlay(206, 120, 300, (170, 110, 230)))
    keep('acolyte', acolyte)
    save_closeup('acolyte', pixelize(acolyte, 118)); save_portrait('acolyte', acolyte, HEADBOX)

    warden = order('male_warrior', 'male_face_01', 'male_hair_01',
                   fx=[rule(CAPE, to_hue(275, 0.55, 0.7)), rule((0, 360, 0.0), desat(0.15, 0.55)), rule(GOLD, to_hue(45, 0.6, 0.9))])
    paint(warden, helmet((84, 88, 104), eye=(190, 130, 255)))
    paint(warden, shield_overlay(70, 186, 42, (60, 62, 76), rim=(150, 120, 210), emblem=(190, 130, 255)))
    paint(warden, spear_overlay(214, 30, 300, head=(220, 190, 90)))
    keep('warden', warden)
    save_closeup('warden', pixelize(warden, 122)); save_portrait('warden', warden, HEADBOX)

    ext = order('female_mage', 'female_face_05', 'female_hair_01',
                fx=[rule(BLUE, to_hue(282, 0.7, 0.5)), rule(CAPE, to_hue(45, 0.7, 0.95)), rule(GREEN, to_hue(282, 0.6, 0.45))])
    ed = ImageDraw.Draw(ext)
    ed.polygon([(84, 50), (128, -6), (172, 50)], fill=(236, 196, 80), outline=OUTLINE[:3])  # gold mitre
    ed.ellipse((112, 14, 144, 38), fill=(255, 245, 220), outline=OUTLINE[:3], width=2)
    ed.ellipse((122, 20, 134, 32), fill=(170, 60, 230))
    paint(ext, staff_overlay(214, 70, 310, (200, 120, 255)))
    big = Image.new('RGBA', (256, 330), (0, 0, 0, 0)); big.alpha_composite(ext, (0, 10))
    keep('extractor', big)
    save_closeup('extractor', pixelize(big, 132)); save_portrait('extractor', ext, HEADBOX)

    # ---- Lucifer: black robe, white hair, ember eyes, ruined black wings. Built from the mage silhouette.
    luc = compose('male_mage', face='male_face_06', hair='male_hair_06',
                  outfit_fx=[rule(BLUE, to_hue(0, 0.12, 0.22)), rule(GOLD, to_hue(355, 0.85, 0.75))],
                  hair_fx=[(0, 360, 0.0, lambda h, s, v: (h, s * 0.04, np.minimum(1, v * 1.55 + 0.12)))])  # silver-white hair
    wl = Image.new('RGBA', (300, 330), (0, 0, 0, 0))
    wd = ImageDraw.Draw(wl)
    for side in (-1, 1):
        cx = 150
        pts = [(cx, 140), (cx + side * 140, 20), (cx + side * 120, 90), (cx + side * 146, 120), (cx + side * 110, 170), (cx + side * 128, 220), (cx + side * 60, 200)]
        wd.polygon(pts, fill=(28, 20, 30), outline=(120, 20, 30))
        for k in range(5):
            wd.line((cx + side * 30, 150, cx + side * (70 + k * 14), 40 + k * 36), fill=(70, 30, 40), width=3)
    wl.alpha_composite(luc, (22, 6))
    ld = ImageDraw.Draw(wl)
    for ex in (128, 152):  # ember eyes
        ld.rectangle((ex - 4, 86, ex + 2, 90), fill=(255, 90, 50))
    keep('lucifer', wl)
    save_closeup('lucifer', pixelize(wl, 132))
    lp = Image.new('RGBA', (256, 320), (0, 0, 0, 0)); lp.alpha_composite(luc)
    save_portrait('lucifer', lp, HEADBOX)

    # ---- Bellford townsfolk: full figures (map sprites) and matching portraits
    def towns(key, outfit, face, hairn, fx=None, hfx=None, fn=None, portrait=True):
        im = compose(outfit, face=face, hair=hairn, outfit_fx=fx, hair_fx=hfx)
        if fn: paint(im, fn)
        keep(key, im)
        if portrait: save_portrait(key, im, HEADBOX)
        return im
    WHITE = [rule((0, 360, 0.0), desat(0.05, 1.5))]
    grey_hair = [(0, 360, 0.0, lambda h, s, v: (h, s * 0.1, np.minimum(1, v * 1.3 + 0.2)))]
    towns('baker', 'female_monk', 'female_face_04', 'female_hair_02', fx=[rule((0, 360, 0.0), to_hue(30, 0.35, 0.9))], fn=lambda d: (apron(d), chef_hat(d)))
    towns('priest', 'male_mage', 'male_face_03', 'male_hair_06', fx=[rule(BLUE, desat(0.05, 1.6)), rule(GOLD, to_hue(48, 0.7, 1.0))], hfx=grey_hair)
    towns('merchant', 'male_ranger', 'male_face_05', 'male_hair_03', fx=[rule(GREEN, to_hue(285, 0.5, 0.7)), rule(CAPE, to_hue(45, 0.7, 0.9))], fn=cap((120, 60, 150)))
    towns('guard', 'male_warrior', 'male_face_02', 'male_hair_01', fx=[rule(CAPE, to_hue(215, 0.65, 0.85))], fn=helmet((150, 160, 180), crest=(40, 90, 200), visor=False), portrait=False)
    towns('villager', 'female_ranger', 'female_face_03', 'female_hair_05', fx=[rule(GREEN, to_hue(28, 0.55, 0.85)), rule(CAPE, to_hue(200, 0.4, 0.8))])
    towns('villager2', 'male_monk', 'male_face_04', 'male_hair_02', fx=[rule((0, 360, 0.15), to_hue(165, 0.4, 0.75))], portrait=False)
    towns('ferryman', 'male_ranger', 'male_face_02', 'male_hair_05', fx=[rule(GREEN, to_hue(32, 0.45, 0.6))], hfx=grey_hair, fn=straw_hat)
    towns('kid', 'male_ranger', 'male_face_01', 'male_hair_03', fx=[rule(GREEN, to_hue(10, 0.55, 0.85))], portrait=False)



# --------------------------------------------------------------------------- 2b. Chapter 2 characters
# Blade outlines of the starter sword on the two hero stills, in 300x400 thumbnail coordinates; erased before
# a different weapon family is drawn into the same hand. Hand (grip) points in the same coordinates.
BLADE = {'lead_f': [(70, 236), (112, 236), (104, 256), (64, 352), (34, 352), (74, 256)],
         'lead_m': [(48, 218), (98, 222), (86, 244), (40, 352), (12, 352), (58, 238)]}
GRIP = {'lead_f': (92, 238), 'lead_m': (72, 230)}
WOOD, WOOD_D, STEEL, STEEL_D, BRASS = (128, 84, 46), (84, 54, 30), (214, 218, 228), (130, 136, 150), (214, 168, 64)
FAMILIES = ['bow', 'lance', 'dagger', 'spear', 'hammer', 'staff', 'whip', 'axe']


def strip_sword(key):
    im = HIRES_STILL[key].copy()
    W, H = im.size; k = W / 300
    mask = Image.new('L', im.size, 0)
    ImageDraw.Draw(mask).polygon([(x * k, y * k) for x, y in BLADE[key]], fill=255)
    a = np.array(im).astype(int); mk = np.array(mask) > 0
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    keep = ((r > 1.6 * g) & (r > 90)) | ((r > g) & (g > b) & (r < 150) & (r - b > 30) & (r - b < 90))  # cape red, glove brown
    a[mk & ~keep] = 0
    return Image.fromarray(a.astype(np.uint8), 'RGBA')


def weapon_layer(size, family, gx, gy, k):
    """An original weapon silhouette held at (gx, gy) on a canvas of `size`; k = pixels per thumbnail unit."""
    L = Image.new('RGBA', size, (0, 0, 0, 0)); d = ImageDraw.Draw(L)
    O = OUTLINE[:3]; w = max(3, int(5 * k))

    def P(x, y): return (gx + x * k, gy + y * k)

    # map sprites shrink the still ~35x, so weapons are drawn bold enough to survive as 1-2 pixel silhouettes
    def shaft(x0, y0, x1, y1, col=WOOD, width=5):
        d.line([P(x0, y0), P(x1, y1)], fill=O, width=int((width * 2 + 5) * k))
        d.line([P(x0, y0), P(x1, y1)], fill=col, width=int(width * 2 * k))

    def poly(pts, col):
        pts = [(x * 1.25, y * 1.1) if (x, y) != (0, 0) else (x, y) for x, y in pts]
        d.polygon([P(x, y) for x, y in pts], fill=col, outline=O)
        d.line([P(x, y) for x, y in pts + pts[:1]], fill=O, width=max(3, int(3 * k)))

    if family == 'bow':      # Reedbow: tall recurve held upright at the side
        box = [P(-52, -84), P(0, 90)]
        d.arc(box, 280, 80, fill=O, width=int(16 * k)); d.arc(box, 280, 80, fill=WOOD, width=int(11 * k))
        d.line([P(-22, -80), P(-22, 86)], fill=(236, 232, 214), width=max(3, int(3 * k)))
        poly([(-2, -6), (6, -6), (6, 6), (-2, 6)], (160, 40, 40))  # red grip wrap
    elif family == 'lance':  # Tollkeeper: long lance with a conical vamplate and a toll pennant
        shaft(22, -150, -14, 110, WOOD, 6)
        poly([(22, -150), (30, -176), (16, -150)], STEEL)
        poly([(-6, 4), (14, -30), (24, -22), (2, 10)], STEEL_D)
        poly([(19, -136), (46, -128), (19, -118)], (40, 110, 180))
    elif family == 'dagger':  # Lockpick: short slim blade pointing down, brass ring pommel
        poly([(-5, 8), (5, 8), (-14, 58), (-20, 54)], STEEL)
        shaft(-10, 6, 10, 6, BRASS, 4)
        d.ellipse([P(0, -16), P(14, -2)], outline=BRASS, width=int(5 * k))
    elif family == 'spear':  # Sounding Rod: plain pole with depth notches and a leaf head
        shaft(4, -150, -8, 110, WOOD, 5)
        poly([(4, -150), (12, -168), (6, -190), (-2, -168)], STEEL)
        for t in range(1, 6):
            y = -120 + t * 34; x = 4 - (12 * (y + 150) / 260)
            d.line([P(x - 7, y), P(x + 7, y)], fill=(240, 230, 200), width=max(3, int(3 * k)))
    elif family == 'hammer':  # Millstone: short haft ending in a grinding-stone head
        shaft(0, -10, -26, 74, WOOD, 6)
        d.ellipse([P(-62, 50), P(-2, 110)], fill=(150, 146, 138), outline=O, width=int(5 * k))
        d.ellipse([P(-38, 74), P(-26, 86)], fill=(60, 56, 54))
        d.arc([P(-56, 56), P(-8, 104)], 200, 290, fill=(196, 192, 182), width=int(4 * k))
    elif family == 'staff':  # Ash Oar: an oar used as a staff, blade down
        shaft(6, -120, -14, 70, (176, 150, 112), 5)
        poly([(-10, 62), (-2, 64), (-8, 118), (-24, 116), (-22, 70)], (196, 170, 128))
    elif family == 'whip':  # Bell Rope: hanging coils of rope with a small brass bell
        pts = [P(0, 0), P(-14, 18), P(-4, 36), P(-20, 54), P(-8, 70), P(-22, 86)]
        d.line(pts, fill=O, width=int(14 * k), joint='curve'); d.line(pts, fill=(206, 170, 100), width=int(9 * k), joint='curve')
        d.ellipse([P(-36, 80), P(-10, 106)], fill=BRASS, outline=O, width=int(4 * k))
        shaft(-4, -4, 6, 6, (110, 70, 40), 6)
    elif family == 'axe':   # Breaker: long haft with a heavy bearded head
        shaft(4, -16, -22, 96, WOOD, 6)
        poly([(-16, 64), (-48, 52), (-56, 76), (-44, 98), (-20, 84)], STEEL)
        d.line([P(-62, 62), P(-64, 100)], fill=(250, 250, 255), width=max(3, int(3 * k)))
    return L


HIRES_STILL = {}


def lead_variants():
    for key in ('lead_f', 'lead_m'):
        HIRES_STILL[key] = HIRES[key].convert('RGBA')
        base = strip_sword(key)
        W, H = base.size; k = W / 300
        gx, gy = GRIP[key][0] * k, GRIP[key][1] * k
        for fam in FAMILIES:
            big = Image.new('RGBA', (W + int(120 * k), H + int(60 * k)), (0, 0, 0, 0))
            ox, oy = int(60 * k), int(40 * k)
            back = False
            wl = weapon_layer(big.size, fam, gx + ox, gy + oy, k)
            if back: big.alpha_composite(wl)
            big.alpha_composite(base, (ox, oy))
            if not back: big.alpha_composite(wl)
            big = bbox_crop(big)
            vkey = f'{key}_{fam}'
            HIRES[vkey] = big
            SPRITES[vkey] = dict(SPRITES[key])
            SPRITE_H[vkey] = 44 if fam in ('lance', 'spear') else 42
            save_closeup(vkey, pixelize(big, 124 if fam not in ('lance', 'spear') else 132, colors=44))


def hound(coat=(120, 92, 70), dark=(70, 50, 40), collar=(170, 30, 40)):
    """Side-view war hound facing right (original drawing)."""
    img = Image.new('RGBA', (220, 150), (0, 0, 0, 0)); d = ImageDraw.Draw(img); O = OUTLINE[:3]
    for lx in (52, 70, 140, 158):  # legs
        d.polygon([(lx, 92), (lx + 12, 92), (lx + 10, 140), (lx - 2, 140)], fill=dark, outline=O)
    d.polygon([(30, 70), (60, 52), (150, 54), (176, 40), (192, 26), (204, 40), (214, 52), (204, 62), (184, 66), (170, 84), (168, 104), (40, 104), (20, 90)], fill=coat, outline=O)
    d.polygon([(186, 24), (192, 4), (200, 26)], fill=dark, outline=O)                 # ear
    d.polygon([(30, 72), (6, 52), (2, 58), (24, 82)], fill=coat, outline=O)            # tail
    d.line((176, 44, 178, 72), fill=collar, width=7)                                   # collar
    d.ellipse((194, 34, 200, 40), fill=(250, 220, 80))                                 # eye
    d.polygon([(206, 56), (216, 52), (214, 58)], fill=(240, 240, 240))                 # fang
    d.line((70, 66, 140, 64), fill=tuple(min(255, c + 30) for c in coat), width=4)    # highlight
    return img


def torch_overlay(x, y):
    def f(d):
        d.line((x, y, x - 10, y + 70), fill=(100, 64, 34), width=7)
        d.polygon([(x - 10, y + 4), (x, y - 34), (x + 4, y - 14), (x + 12, y - 28), (x + 12, y + 4)], fill=(255, 140, 40), outline=OUTLINE[:3])
        d.polygon([(x - 2, y), (x + 3, y - 18), (x + 7, y)], fill=(255, 230, 120))
    return f


def hook_overlay(x, y0, y1):
    def f(d):
        d.line((x, y0, x, y1), fill=(90, 70, 50), width=8)
        d.arc((x - 30, y0 - 30, x + 6, y0 + 6), 180, 360, fill=(170, 176, 186), width=8)
        d.line((x - 30, y0 - 12, x - 28, y0 + 6), fill=(170, 176, 186), width=7)
    return f


def axe_overlay(x, y0, y1):
    def f(d):
        d.line((x, y0, x, y1), fill=(110, 72, 40), width=6)
        d.polygon([(x, y0 + 4), (x + 30, y0 - 10), (x + 34, y0 + 22), (x, y0 + 28)], fill=(190, 196, 206), outline=OUTLINE[:3])
    return f


def kerchief(color):
    def f(d):
        d.polygon([(84, 40), (128, 16), (172, 40), (176, 58), (80, 58)], fill=color, outline=OUTLINE[:3])
    return f


def band(color):
    def f(d):
        d.rectangle((70, 150, 92, 164), fill=(240, 240, 240), outline=OUTLINE[:3])
        d.line((81, 151, 81, 163), fill=color, width=4); d.line((72, 157, 90, 157), fill=color, width=4)
    return f


def wide_hat(color):
    def f(d):
        d.ellipse((60, 38, 196, 62), fill=color, outline=OUTLINE[:3], width=3)
        d.polygon([(100, 48), (128, -4), (156, 48)], fill=color, outline=OUTLINE[:3])
    return f


def ch2_characters():
    def keep(key, fig, closeup=True, h=None):
        HIRES[key] = fig
        SPRITES.setdefault(key, dict(weapon='none'))
        if h: SPRITE_H[key] = h
        if closeup: save_closeup(key, pixelize(fig, 120, colors=44))
        return fig

    def imperial(outfit, face, hairn, main=355, fx=None):
        return compose(outfit, face=face, hair=hairn, outfit_fx=fx or [rule(CAPE, to_hue(main, 0.85, 0.75)), rule(GREEN, to_hue(main, 0.6, 0.5)), rule(BLUE, to_hue(0, 0.1, 0.35))])

    # Imperial river garrison: crimson team colour, a different silhouette for every type.
    pike = imperial('male_warrior', 'male_face_02', 'male_hair_01')
    paint(pike, cone_helmet((150, 150, 160), plume=(190, 30, 40)))
    paint(pike, hook_overlay(214, 40, 310))
    keep('c2_pike', pike)
    keep('c2_hound', hound(), h=30); SIDE_VIEW.add('c2_hound')
    arch = imperial('female_ranger', 'female_face_04', 'female_hair_02')
    paint(arch, hood((120, 70, 40)))
    paint(arch, bow_overlay(206, 110, 270))
    keep('c2_archer', arch)
    guard = imperial('male_warrior', 'male_face_04', 'male_hair_02', fx=[rule(CAPE, to_hue(355, 0.85, 0.7)), rule((0, 360, 0.0), desat(0.15, 0.7))])
    paint(guard, helmet((140, 146, 160), crest=None, visor=True))
    paint(guard, shield_overlay(66, 190, 52, (150, 156, 170), rim=(90, 96, 110), emblem=(190, 30, 40)))
    paint(guard, axe_overlay(214, 120, 300))
    keep('c2_guard', guard)
    medic = imperial('female_monk', 'female_face_01', 'female_hair_05', fx=[rule((0, 360, 0.0), desat(0.06, 1.5))])
    paint(medic, band((200, 30, 40)))
    paint(medic, staff_overlay(206, 120, 300, (240, 240, 240)))
    keep('c2_medic', medic); save_portrait('c2_medic', medic, HEADBOX)
    sapper = imperial('male_ranger', 'male_face_06', 'male_hair_04', main=20)
    paint(sapper, cap((90, 60, 40)))
    paint(sapper, torch_overlay(206, 170))
    keep('c2_sapper', sapper)
    witch = imperial('female_mage', 'female_face_06', 'female_hair_06', fx=[rule(BLUE, to_hue(330, 0.55, 0.35)), rule(CAPE, to_hue(20, 0.9, 0.9))])
    paint(witch, wide_hat((50, 20, 40)))
    paint(witch, staff_overlay(206, 110, 300, (255, 120, 40)))
    keep('c2_witch', witch)
    capt = imperial('male_warrior', 'male_face_05', 'male_hair_03', fx=[rule(CAPE, to_hue(355, 0.9, 0.8)), rule(GOLD, to_hue(46, 0.8, 1.0))])
    capt_p = capt.copy()
    paint(capt, helmet((200, 170, 80), crest=(200, 30, 40), visor=False))
    paint(capt, spear_overlay(214, 30, 310, head=(230, 200, 100)))
    keep('c2_captain', capt); save_portrait('captain', capt_p, HEADBOX)
    olt = compose('male_warrior', face='male_face_01', hair='male_hair_06',
                  outfit_fx=[rule(CAPE, to_hue(200, 0.5, 0.45)), rule((0, 360, 0.0), desat(0.2, 0.6)), rule(GOLD, to_hue(40, 0.6, 0.85))],
                  hair_fx=[(0, 360, 0.0, lambda h, s, v: (h, s * 0.1, np.minimum(1, v * 1.2 + 0.25)))])
    olt_p = olt.copy()
    paint(olt, shield_overlay(66, 196, 46, (60, 90, 110), rim=(180, 160, 90), emblem=(120, 200, 230)))
    paint(olt, hook_overlay(218, 30, 312))
    big = Image.new('RGBA', (272, 330), (0, 0, 0, 0)); big.alpha_composite(olt, (8, 10))
    keep('c2_warden', big, h=46); save_portrait('olt', olt_p, HEADBOX)

    # Highwater people
    def person(key, outfit, face, hairn, fx=None, hfx=None, fn=(), h=None, closeup=False):
        im = compose(outfit, face=face, hair=hairn, outfit_fx=fx, hair_fx=hfx)
        for f in fn: paint(im, f)
        keep(key, im, closeup=closeup, h=h)
        save_portrait(key, im, HEADBOX)
        return im
    grey = [(0, 360, 0.0, lambda h, s, v: (h, s * 0.1, np.minimum(1, v * 1.3 + 0.2)))]
    person('mara', 'female_ranger', 'female_face_03', 'female_hair_03', fx=[rule(GREEN, to_hue(190, 0.55, 0.7)), rule(CAPE, to_hue(40, 0.4, 0.7))], fn=[dagger_overlay(190, 220)], closeup=True)
    person('edda', 'female_monk', 'female_face_05', 'female_hair_01', fx=[rule((0, 360, 0.0), to_hue(212, 0.3, 0.85))], fn=[band((200, 30, 40)), staff_overlay(206, 120, 300, (230, 230, 240))], closeup=True)
    person('pip', 'male_ranger', 'male_face_01', 'male_hair_05', fx=[rule(GREEN, to_hue(28, 0.5, 0.8))], fn=[cap((40, 90, 140))], h=32)
    person('smith', 'male_warrior', 'male_face_04', 'male_hair_02', fx=[rule(CAPE, to_hue(25, 0.4, 0.45))], fn=[apron])
    person('bellkeeper', 'male_mage', 'male_face_06', 'male_hair_06', fx=[rule(BLUE, to_hue(30, 0.4, 0.45)), rule(GOLD, to_hue(40, 0.6, 0.9))], hfx=grey)
    person('hwbaker', 'female_monk', 'female_face_02', 'female_hair_04', fx=[rule((0, 360, 0.0), to_hue(20, 0.3, 0.9))], fn=[apron, kerchief((60, 120, 170))])
    person('clerk', 'male_mage', 'male_face_05', 'male_hair_01', fx=[rule(BLUE, desat(0.1, 0.8)), rule(GOLD, to_hue(0, 0.0, 0.7))], fn=[cap((60, 60, 70))])
    child = compose('male_ranger', face='male_face_01', hair='male_hair_03', outfit_fx=[rule(GREEN, to_hue(10, 0.55, 0.85))])
    save_portrait('child', child, HEADBOX)

# --------------------------------------------------------------------------- 3. procedural map sprites (32x32, 4 dirs x 4 frames)
def hexc(h):
    h = h.lstrip('#'); return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4)) + (255,)


def shade(c, f):
    return tuple(max(0, min(255, int(v * f))) for v in c[:3]) + (255,)


SPRITES = {
    'lead_m': dict(skin='#f1c49b', hair='#7a4a26', style='spiky', body='#b8bec8', trim='#6b4a2a', legs='#3b3346', cape='#b3302c', weapon='sword'),
    'lead_f': dict(skin='#f3c8a4', hair='#b4492a', style='ponytail', body='#c0c4cc', trim='#6b4a2a', legs='#4a4060', cape='#b3302c', weapon='sword'),
    'nera': dict(skin='#f4cfae', hair='#e8c35a', style='hood', hood='#4d6b2a', body='#5b7a32', trim='#6b4a2a', legs='#4a3524', cape='#46622a', weapon='bow'),
    'orren': dict(skin='#eec29e', hair='#25305e', style='short', body='#2d3d8f', trim='#d8a640', legs='#2d3d8f', robe=True, weapon='staff', gem='#5ab4ff'),
    'sela': dict(skin='#f0c09a', hair='#6a3e22', style='bun', ribbon='#c2302c', body='#ece0c4', trim='#c2302c', legs='#5a3e2c', weapon='fists'),
    'brann': dict(skin='#e4b48c', hair='#1e1a22', style='spiky', body='#3a5aa8', trim='#d8c070', legs='#2b2a3a', weapon='spear', mount='#8c5c38', mane='#3c2818'),
    'ivo': dict(skin='#eab890', hair='#c8a060', style='short', body='#2e8a86', trim='#6b4a2a', legs='#4a3a2a', weapon='dagger'),
    'tala': dict(skin='#8a5a3c', hair='#2a1e1a', style='helmet', helm='#a8adb8', body='#9aa0ac', trim='#7a4a2a', legs='#55555f', weapon='axe', wide=True),
    'venn': dict(skin='#f2d0b4', hair='#eef0f6', style='short', body='#7ab4e0', trim='#ffffff', legs='#5a6a80', weapon='sword', wings='#eef0f6'),
    'soldier': dict(skin='#e0ae88', hair='#3a2a20', style='helmet', helm='#9a6a30', crest='#a82030', body='#8e1c26', trim='#2a2228', legs='#2a2228', weapon='sword'),
    'spearman': dict(skin='#e0ae88', hair='#3a2a20', style='helmet', helm='#9a6a30', crest='#a82030', body='#8e1c26', trim='#2a2228', legs='#2a2228', weapon='spear'),
    'archer': dict(skin='#e0ae88', hair='#3a2a20', style='hood', hood='#7a1822', body='#8e1c26', trim='#2a2228', legs='#2a2228', weapon='bow'),
    'hunter': dict(skin='#d8a47e', hair='#20201c', style='short', body='#26382e', trim='#b02030', legs='#1c241e', weapon='dagger', scarf='#b02030'),
    'acolyte': dict(skin='#ecc8a8', hair='#9a9a9a', style='hood', hood='#ece8dc', body='#ece8dc', trim='#d0a840', legs='#ece8dc', robe=True, weapon='staff', gem='#b070ff'),
    'warden': dict(skin='#ecc8a8', hair='#9a9a9a', style='helmet', helm='#e6e0cc', eye='#a060f0', body='#e6e0cc', trim='#d0a840', legs='#8a8470', weapon='spear'),
    'extractor': dict(skin='#f0d0b8', hair='#d8d8d8', style='mitre', hood='#f2eee4', body='#f2eee4', trim='#9a60e0', legs='#f2eee4', robe=True, weapon='staff', gem='#c080ff', eye='#a060f0'),
    'lucifer': dict(skin='#f4e4dc', hair='#f4f4f8', style='long', body='#1a1420', trim='#8a1a28', legs='#1a1420', robe=True, weapon='none', wings='#221822', eyes='#ff5a32'),
    'baker': dict(skin='#f0c6a0', hair='#5a3a22', style='chef', body='#f4f0e6', trim='#c89a5a', legs='#6a4a32', weapon='none', apron=True),
    'priest': dict(skin='#c89070', hair='#e0e0e0', style='short', body='#7a7a86', trim='#e8d27a', legs='#7a7a86', robe=True, weapon='none'),
    'merchant': dict(skin='#f0c4a0', hair='#3a2a1a', style='short', body='#6a3a8a', trim='#e8c060', legs='#3a2a3a', weapon='none'),
    'ferryman': dict(skin='#d8a078', hair='#8a8a8a', style='straw', body='#6a5a3a', trim='#3a3a2a', legs='#4a3a2a', weapon='none'),
    'pell': dict(skin='#f0c0a0', hair='#c08040', style='short', body='#8e1c26', trim='#2a2228', legs='#2a2228', weapon='none'),
    'kid': dict(skin='#f4cca8', hair='#2a1a10', style='spiky', body='#d8a030', trim='#6a4a2a', legs='#4a5a8a', weapon='none', small=True),
    'villager': dict(skin='#eab890', hair='#a0522d', style='bun', body='#4a7a5a', trim='#e0d0a0', legs='#4a3a2a', weapon='none'),
    'villager2': dict(skin='#9a6a48', hair='#1a1a1a', style='short', body='#a05a2a', trim='#e0d0a0', legs='#3a3a4a', weapon='none'),
    'guard': dict(skin='#e0ae88', hair='#3a2a20', style='helmet', helm='#8a9aaa', body='#3a5aa8', trim='#d8c070', legs='#2b2a3a', weapon='spear'),
}


def draw_sprite(p, direction, frame):
    """Draw one 32x32 chibi frame. direction: down/up/left/right(=mirrored left). frame 0..3."""
    im = Image.new('RGBA', (32, 32), (0, 0, 0, 0))
    px = im.load()
    def rect(x0, y0, x1, y1, c):
        for yy in range(max(0, y0), min(32, y1 + 1)):
            for xx in range(max(0, x0), min(32, x1 + 1)):
                px[xx, yy] = c
    def put(x, y, c):
        if 0 <= x < 32 and 0 <= y < 32: px[x, y] = c
    skin, hair = hexc(p['skin']), hexc(p['hair'])
    body, trim, legs = hexc(p['body']), hexc(p['trim']), hexc(p['legs'])
    small = p.get('small')
    step = [0, 1, 0, -1][frame]
    bob = 1 if frame in (1, 3) else 0
    side = direction in ('left', 'right')
    back = direction == 'up'
    oy = (4 if small else 0) + bob
    mounted = 'mount' in p
    if mounted:
        hc, mn = hexc(p['mount']), hexc(p['mane'])
        hd = shade(hc, 0.75)
        # horse
        if side:
            rect(5, 18 + bob, 25, 25 + bob, hc)
            rect(5, 24 + bob, 25, 25 + bob, hd)
            rect(23, 13 + bob, 28, 19 + bob, hc)  # neck/head forward (left-facing drawn as right then mirrored)
            rect(27, 14 + bob, 30, 17 + bob, hc)
            put(28, 15 + bob, OUTLINE)
            rect(22, 12 + bob, 24, 17 + bob, mn)
            rect(3, 18 + bob, 5, 24 + bob, mn)
            for i, lx in enumerate((7, 11, 18, 22)):
                off = step if i % 2 == 0 else -step
                rect(lx + off, 26 + bob, lx + 1 + off, 30, hd if i % 2 else hc)
        else:
            rect(10, 16 + bob, 21, 27 + bob, hc)
            rect(10, 25 + bob, 21, 27 + bob, hd)
            if not back:
                rect(13, 10 + bob, 18, 18 + bob, hc); rect(14, 9 + bob, 17, 10 + bob, mn); put(14, 13 + bob, OUTLINE); put(17, 13 + bob, OUTLINE)
            else:
                rect(14, 22 + bob, 17, 29 + bob, mn)
            for i, lx in enumerate((11, 19)):
                off = step if i == 0 else -step
                rect(lx, 27 + bob + max(0, off), lx + 1, 30, hd)
        oy = -6 + bob
    wings = p.get('wings')
    if wings:
        wc = hexc(wings); wd = shade(wc, 0.7)
        if back or not side:
            rect(3, 11 + oy, 9, 19 + oy, wc); rect(22, 11 + oy, 28, 19 + oy, wc)
            rect(4, 17 + oy, 9, 21 + oy, wd); rect(22, 17 + oy, 27, 21 + oy, wd)
        else:
            rect(15, 9 + oy, 24, 18 + oy, wc); rect(17, 16 + oy, 24, 21 + oy, wd)
    cape = p.get('cape')
    if cape and not side and back:
        rect(10, 15 + oy, 21, 26 + oy, hexc(cape))
    elif cape and side:
        rect(17, 15 + oy, 20, 25 + oy, hexc(cape))
    # legs
    robe = p.get('robe')
    lx0 = 12 if not side else 13
    if not mounted:
        if robe:
            rect(10, 21 + oy, 21, 28 + oy, body)
            rect(10, 27 + oy, 21, 28 + oy, shade(body, 0.8))
            rect(12 + (step if not side else 0), 29, 14 + (step if not side else 0), 30, shade(legs, 0.6))
            rect(17 - (step if not side else 0), 29, 19 - (step if not side else 0), 30, shade(legs, 0.6))
        elif side:
            rect(14 + step, 23 + oy, 16 + step, 29, legs); rect(15 - step, 23 + oy, 17 - step, 29, shade(legs, 0.8))
            rect(14 + step, 30, 17 + step, 30, shade(trim, 0.6)); rect(15 - step, 30, 17 - step, 30, shade(trim, 0.5))
        else:
            l_up = max(0, step); r_up = max(0, -step)
            rect(12, 23 + oy, 14, 29 - l_up, legs); rect(17, 23 + oy, 19, 29 - r_up, legs)
            rect(12, 30 - l_up, 14, 30 - l_up, shade(trim, 0.6)); rect(17, 30 - r_up, 19, 30 - r_up, shade(trim, 0.6))
    # torso
    wide = p.get('wide')
    tx0, tx1 = (10, 21) if not side else (12, 19)
    if wide: tx0 -= 1; tx1 += 1
    rect(tx0, 15 + oy, tx1, 22 + oy, body)
    rect(tx0, 21 + oy, tx1, 22 + oy, shade(body, 0.78))
    rect(tx0, 20 + oy, tx1, 20 + oy, trim)  # belt
    if p.get('apron') and not back: rect(12, 16 + oy, 19, 23 + oy, hexc('#ffffff'))
    if p.get('scarf'): rect(tx0, 15 + oy, tx1, 16 + oy, hexc(p['scarf']))
    if cape and not back and not side:
        rect(tx0 - 1, 15 + oy, tx0, 23 + oy, hexc(cape)); rect(tx1, 15 + oy, tx1 + 1, 23 + oy, hexc(cape))
    # arms
    swing = step
    if side:
        rect(15 - swing, 16 + oy, 17 - swing, 21 + oy, shade(body, 0.85)); put(16 - swing, 22 + oy, skin)
    else:
        rect(tx0 - 2, 16 + oy, tx0 - 1, 21 + oy + swing, shade(body, 0.85)); rect(tx1 + 1, 16 + oy, tx1 + 2, 21 + oy - swing, shade(body, 0.85))
        put(tx0 - 2, 22 + oy + swing, skin); put(tx1 + 2, 22 + oy - swing, skin)
    # head
    hx0, hx1, hy0, hy1 = (10, 21, 4 + oy, 15 + oy) if not side else (11, 20, 4 + oy, 15 + oy)
    rect(hx0, hy0 + 2, hx1, hy1, skin)
    rect(hx0 + 1, hy0 + 1, hx1 - 1, hy0 + 1, skin)
    style = p['style']
    hd = shade(hair, 0.75)
    def hairtop():
        rect(hx0, hy0, hx1, hy0 + 4, hair); rect(hx0 + 1, hy0 - 1, hx1 - 1, hy0 - 1, hair)
        rect(hx0, hy0 + 4, hx0 + 1, hy0 + 8, hair); rect(hx1 - 1, hy0 + 4, hx1, hy0 + 8, hair)
    if back:
        rect(hx0, hy0 - 1, hx1, hy1 - 1, hair); rect(hx0, hy1 - 2, hx1, hy1 - 1, hd)
    else:
        hairtop()
    if style == 'spiky':
        for sx in range(hx0, hx1 + 1, 3): put(sx, hy0 - 2, hair)
    elif style == 'ponytail':
        if side: rect(hx1, hy0 + 3, hx1 + 2, hy0 + 11, hair)
        elif back: rect(14, hy1, 17, hy1 + 6, hair)
        else: rect(hx1 + 1, hy0 + 3, hx1 + 2, hy0 + 10, hd)
    elif style == 'bun':
        rect(14, hy0 - 4, 17, hy0 - 1, hair)
        if p.get('ribbon'): rect(18, hy0 - 3, 19, hy0 - 1, hexc(p['ribbon']))
    elif style == 'long':
        rect(hx0 - 1, hy0 + 3, hx0, hy1 + 5, hair); rect(hx1, hy0 + 3, hx1 + 1, hy1 + 5, hair)
        if back: rect(hx0, hy1, hx1, hy1 + 5, hair)
    elif style == 'hood':
        hc = hexc(p['hood'])
        rect(hx0 - 1, hy0 - 2, hx1 + 1, hy0 + 3, hc)
        rect(hx0 - 1, hy0 + 3, hx0, hy1 + 1, hc); rect(hx1, hy0 + 3, hx1 + 1, hy1 + 1, hc)
        if back: rect(hx0 - 1, hy0 - 2, hx1 + 1, hy1 + 1, hc)
        elif not side: rect(hx0 + 1, hy0 + 3, hx0 + 2, hy0 + 6, hair); rect(hx1 - 2, hy0 + 3, hx1 - 1, hy0 + 6, hair)
    elif style in ('helmet',):
        hc = hexc(p['helm'])
        rect(hx0 - 1, hy0 - 2, hx1 + 1, hy0 + 5, hc); rect(hx0 - 1, hy0 + 5, hx1 + 1, hy0 + 5, shade(hc, 0.7))
        if back: rect(hx0 - 1, hy0 - 2, hx1 + 1, hy1 - 2, hc)
        if p.get('crest'): rect(15, hy0 - 4, 16, hy0 - 2, hexc(p['crest']))
        if p.get('eye') and not back and not side: rect(15, hy0 + 1, 16, hy0 + 2, hexc(p['eye']))
    elif style == 'mitre':
        hc = hexc(p['hood'])
        rect(hx0, hy0 - 5, hx1, hy0 + 3, hc)
        rect(hx0 + 2, hy0 - 8, hx1 - 2, hy0 - 5, hc)
        if p.get('eye') and not back: rect(15, hy0 - 4, 16, hy0 - 3, hexc(p['eye']))
    elif style == 'chef':
        rect(hx0, hy0 - 5, hx1, hy0 + 1, hexc('#ffffff')); rect(hx0 - 1, hy0 - 7, hx1 + 1, hy0 - 4, hexc('#ffffff'))
    elif style == 'straw':
        rect(hx0 - 3, hy0 + 1, hx1 + 3, hy0 + 2, hexc('#d8b860')); rect(hx0 + 1, hy0 - 2, hx1 - 1, hy0 + 1, hexc('#d8b860'))
    # face
    if not back:
        ec = hexc(p.get('eyes', '#1c1424'))
        if side:
            put(hx0 + 2, hy0 + 7, ec); put(hx0 + 2, hy0 + 8, ec)
            put(hx0, hy0 + 9, skin)  # nose
        else:
            put(hx0 + 3, hy0 + 7, ec); put(hx0 + 3, hy0 + 8, ec); put(hx1 - 3, hy0 + 7, ec); put(hx1 - 3, hy0 + 8, ec)
            put(15, hy0 + 10, shade(skin, 0.8)); put(16, hy0 + 10, shade(skin, 0.8))
    # weapon
    w = p.get('weapon', 'none')
    metal, wood = hexc('#d8dce4'), hexc('#8a5a30')
    if w != 'none' and w != 'fists':
        hx = (tx1 + 2) if not side else 11 - swing
        hy = 22 + oy - (swing if not side else 0)
        if back: hx = tx0 - 2
        if w == 'sword':
            rect(hx, hy - 8, hx, hy - 1, metal); put(hx - 1, hy, trim); put(hx + 1, hy, trim)
        elif w == 'spear':
            rect(hx, hy - 16, hx, hy + 3, wood); rect(hx - 1, hy - 19, hx + 1, hy - 17, metal); put(hx, hy - 20, metal)
        elif w == 'staff':
            rect(hx, hy - 12, hx, hy + 4, wood); rect(hx - 1, hy - 15, hx + 1, hy - 13, hexc(p.get('gem', '#5ab4ff')))
        elif w == 'bow':
            bx = (tx0 - 3) if not side else 10
            if back: bx = tx1 + 2
            rect(bx, 14 + oy, bx, 24 + oy, wood); put(bx + 1, 13 + oy, wood); put(bx + 1, 25 + oy, wood)
        elif w == 'dagger':
            rect(hx, hy - 4, hx, hy - 1, metal)
        elif w == 'axe':
            rect(hx, hy - 10, hx, hy + 2, wood); rect(hx + 1, hy - 10, hx + 3, hy - 6, metal)
    if mounted and w == 'spear' and side:
        pass
    img = add_outline_inplace(im)
    if direction == 'right':
        img = img.transpose(Image.FLIP_LEFT_RIGHT)
    return img


def add_outline_inplace(im):
    a = np.array(im)
    solid = a[..., 3] > 0
    n = np.zeros_like(solid)
    n[1:, :] |= solid[:-1, :]; n[:-1, :] |= solid[1:, :]; n[:, 1:] |= solid[:, :-1]; n[:, :-1] |= solid[:, 1:]
    a[n & ~solid] = OUTLINE
    return Image.fromarray(a, 'RGBA')


SP = 48  # map sprite frame size


def shrink(fig, w, h, colors=24):
    """Premultiplied box downscale + punchier colour + small palette + 1px dark outline."""
    arr = np.array(fig.convert('RGBA')).astype(np.float32) / 255
    arr[..., :3] *= arr[..., 3:4]
    pm = Image.fromarray((arr * 255).astype(np.uint8), 'RGBA').resize((w, h), Image.BOX)
    a = np.array(pm).astype(np.float32)
    alpha = a[..., 3:4] / 255
    rgb = np.where(alpha > 0, a[..., :3] / np.maximum(alpha, 1e-6), 0)
    im = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), 'RGB')
    im = ImageEnhance.Color(im).enhance(1.35)
    im = ImageEnhance.Contrast(im).enhance(1.15)
    q = im.quantize(colors=colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert('RGB')
    res = Image.fromarray(np.dstack([np.array(q), ((alpha[..., 0] > 0.45) * 255).astype(np.uint8)]), 'RGBA')
    return add_outline(res)


def back_view(img):
    """Approximate the back: the head becomes hair, the body a little darker."""
    a = np.array(img).astype(np.int32)
    solid = a[..., 3] > 0
    ys = np.where(solid.any(1))[0]
    top, bot = ys[0], ys[-1]
    head_end = top + int((bot - top) * 0.3)
    hair_rows = a[top:top + max(2, (head_end - top) // 3)]
    m = (hair_rows[..., 3] > 0) & (hair_rows[..., :3].sum(-1) > 60)
    hair = np.median(hair_rows[m][:, :3], axis=0) if m.any() else np.array([60, 40, 30])
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    skin = (r > 120) & (r > g + 12) & (g > b) & (r - b > 35) & (r - b < 130)
    for y in range(top, head_end + 1):
        row = skin[y] & solid[y]
        a[y, row, :3] = hair
    body = solid.copy(); body[:head_end + 1] = False
    a[body, :3] = (a[body, :3] * 0.82).astype(np.int32)
    a[np.array(img)[..., :3].sum(-1) < 70] = np.array(img)[np.array(img)[..., :3].sum(-1) < 70]  # keep outline
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), 'RGBA')


def frame_of(img, bob=0, swap_legs=False):
    c = Image.new('RGBA', (SP, SP), (0, 0, 0, 0))
    im = img
    if swap_legs:
        im = img.copy()
        cut = int(img.height * 0.72)
        legs = img.crop((0, cut, img.width, img.height)).transpose(Image.FLIP_LEFT_RIGHT)
        im.paste((0, 0, 0, 0), (0, cut, img.width, img.height))
        im.alpha_composite(legs, (0, cut))
    c.alpha_composite(im, ((SP - im.width) // 2, SP - 1 - im.height - bob))
    return c


SPRITE_H = {'kid': 32, 'extractor': 46, 'brann': 46, 'lucifer': 46, 'venn': 44}
SIDE_VIEW = {'brann'}  # already drawn in profile, facing right


def hires_sprite(key):
    fig = bbox_crop(HIRES[key].convert('RGBA'))
    th = SPRITE_H.get(key, 42)
    s = min(th / fig.height, (SP - 2) / fig.width)
    w, h = max(1, round(fig.width * s)), max(1, round(fig.height * s))
    front = shrink(fig, w, h)
    if key in SIDE_VIEW:
        right = front; down = front; up = back_view(front)
    else:
        down = front
        side = shrink(fig, max(1, round(w * 0.8)), h)
        right = side
        up = back_view(front)
    left = right.transpose(Image.FLIP_LEFT_RIGHT)
    rows = {'down': down, 'left': left, 'right': right, 'up': up}
    sheet = Image.new('RGBA', (SP * 4, SP * 4), (0, 0, 0, 0))
    for r, d in enumerate(('down', 'left', 'right', 'up')):
        img = rows[d]
        frames = [frame_of(img), frame_of(img, 1), frame_of(img), frame_of(img, 1, swap_legs=key not in SIDE_VIEW)]
        for f, fr in enumerate(frames):
            sheet.alpha_composite(fr, (f * SP, r * SP))
    return sheet


def map_sprites():
    for key, p in SPRITES.items():
        if key in HIRES:
            sheet = hires_sprite(key)
        else:  # fallback: old procedural 32px sprite, centred in a 48px frame
            sheet = Image.new('RGBA', (SP * 4, SP * 4), (0, 0, 0, 0))
            for r, d in enumerate(('down', 'left', 'right', 'up')):
                for f in range(4):
                    spr = draw_sprite(p, d, f)
                    sheet.alpha_composite(spr, (f * SP + 8, r * SP + 16))
        sheet.save(out(f'sprites/{key}.png'))
        manifest['sprites'].append(key)


# --------------------------------------------------------------------------- 4. tiles (32x32)
rng = random.Random(7)
T = 32


def noise_fill(img, base, var, density=0.25, seed=0):
    r = random.Random(seed)
    px = img.load()
    for y in range(img.height):
        for x in range(img.width):
            if px[x, y][3] == 0 or px[x, y][:3] == base[:3]:
                c = base
                if r.random() < density:
                    f = 1 + r.uniform(-var, var)
                    c = shade(base, f)
                px[x, y] = c


# Terrain is painted darker and muted so the characters stand out, lit from the top-left.
# Tall and sunken tiles get extra depth (shadows, front faces, banks) from the game engine.
def speckle(d, r, n, box, cols, size=1):
    x0, y0, x1, y1 = box
    for _ in range(n):
        x, y = r.randrange(x0, x1), r.randrange(y0, y1)
        d.rectangle((x, y, x + size - 1, y + size - 1), fill=hexc(r.choice(cols)))


def tile_grass(seed=0, variant=False):
    im = Image.new('RGBA', (T, T), hexc('#4b7536'))
    noise_fill(im, hexc('#4b7536'), 0.10, 0.45, seed)
    r = random.Random(seed + 100)
    d = ImageDraw.Draw(im)
    for _ in range(8 if variant else 5):
        x, y = r.randrange(2, 30), r.randrange(4, 30)
        d.line((x, y, x - 1, y - 3), fill=hexc('#2f5224')); d.line((x + 1, y, x + 2, y - 3), fill=hexc('#2f5224'))
        d.point((x - 1, y - 3), fill=hexc('#6f9c4c'))
    if variant:
        for _ in range(3):
            x, y = r.randrange(3, 29), r.randrange(3, 29)
            d.point((x, y), fill=hexc('#e8d070') if r.random() < 0.5 else hexc('#e8e8e0'))
    return im


def tile_road():
    im = Image.new('RGBA', (T, T), hexc('#9a7c55'))
    noise_fill(im, hexc('#9a7c55'), 0.09, 0.5, 3)
    d = ImageDraw.Draw(im)
    r = random.Random(5)
    d.line((0, 9, 31, 9), fill=hexc('#856a46')); d.line((0, 22, 31, 22), fill=hexc('#856a46'))  # wheel ruts
    speckle(d, r, 7, (1, 1, 30, 30), ['#6e573a', '#b39670'], 2)
    return im


def tile_floor():
    im = Image.new('RGBA', (T, T), hexc('#2e2a34'))
    d = ImageDraw.Draw(im)
    r = random.Random(13)
    for (x, y) in ((0, 0), (16, 0), (0, 16), (16, 16)):
        c = shade(hexc('#4c4754'), r.uniform(0.88, 1.08))
        d.rectangle((x + 1, y + 1, x + 15, y + 15), fill=c)
        d.line((x + 1, y + 1, x + 14, y + 1), fill=shade(c, 1.22)); d.line((x + 1, y + 1, x + 1, y + 14), fill=shade(c, 1.12))
        d.line((x + 1, y + 15, x + 15, y + 15), fill=shade(c, 0.7))
    return im


def tile_bridge():
    im = tile_water(0)
    d = ImageDraw.Draw(im)
    for i in range(8):
        x = i * 4
        d.rectangle((x, 3, x + 3, 28), fill=shade(hexc('#8a5e34'), 1 + (i % 2) * 0.12), outline=hexc('#4a3018'))
    d.rectangle((0, 1, 31, 3), fill=hexc('#5a3c20')); d.rectangle((0, 28, 31, 31), fill=hexc('#3a2614'))
    return im


def tile_woods(seed=0):
    """Dense dark canopy: unmistakably 'forest', with trunks and shade at the base."""
    im = tile_grass(seed + 20)
    d = ImageDraw.Draw(im)
    d.rectangle((0, 22, 31, 31), fill=hexc('#2c4a22'))
    r = random.Random(seed)
    for (tx) in (7, 17, 26):
        d.rectangle((tx - 1, 21, tx + 1, 29), fill=hexc('#4a2e18'))
    for (cx, cy, rad) in ((7, 12, 9), (24, 10, 9), (16, 7, 9), (15, 17, 9), (4, 21, 6), (28, 20, 6)):
        cx += r.randint(-1, 1); cy += r.randint(-1, 1)
        d.ellipse((cx - rad, cy - rad, cx + rad, cy + rad - 1), fill=hexc('#1f4420'), outline=hexc('#122a12'))
    for (cx, cy, rad) in ((7, 12, 9), (24, 10, 9), (16, 7, 9), (15, 17, 9)):
        d.ellipse((cx - rad + 2, cy - rad + 1, cx + 1, cy - 1), fill=hexc('#2f6230'))
        d.ellipse((cx - rad + 4, cy - rad + 2, cx - 2, cy - 4), fill=hexc('#4a8240'))
    return im


def tile_water(frame=0, deep='#1d4670', light='#3f7bb4'):
    im = Image.new('RGBA', (T, T), hexc(deep))
    d = ImageDraw.Draw(im)
    for i in range(6):
        y = (i * 6 + frame * 3) % 32
        x = (i * 11 + frame * 4) % 27
        d.line((x, y, x + 5, y), fill=hexc(light))
        d.point((x + 2, y - 1), fill=hexc('#9cc6ee'))
    return im


def tile_ford(frame=0):
    im = tile_water(frame, '#3f7aa8', '#78b0dc')
    d = ImageDraw.Draw(im)
    for (x, y) in ((4, 5), (18, 3), (11, 15), (24, 19), (5, 24), (18, 26)):
        d.ellipse((x, y, x + 6, y + 4), fill=hexc('#9a9488'), outline=hexc('#4a463e'))
        d.line((x + 1, y + 1, x + 3, y + 1), fill=hexc('#c8c2b4'))
    return im


def tile_wall():
    im = Image.new('RGBA', (T, T), hexc('#25212c'))
    d = ImageDraw.Draw(im)
    for row in range(4):
        off = 8 if row % 2 else 0
        for col in range(-1, 3):
            x = col * 16 + off; y = row * 8
            d.rectangle((x + 1, y + 1, x + 15, y + 7), fill=hexc('#544c64'), outline=hexc('#1b1822'))
            d.line((x + 2, y + 1, x + 14, y + 1), fill=hexc('#6e6684'))
    return im


def tile_cobble():
    """Warm, large flagstones: calm enough that units and objects stand out on the town square."""
    im = Image.new('RGBA', (T, T), hexc('#6c645a'))
    d = ImageDraw.Draw(im)
    r = random.Random(11)
    for row in range(3):
        off = 6 if row % 2 else 0
        y = row * 11
        for col in range(-1, 3):
            x = col * 13 + off
            c = shade(hexc('#9a9080'), r.uniform(0.92, 1.05))
            d.rounded_rectangle((x + 1, y + 1, x + 12, y + 10), 2, fill=c)
            d.line((x + 2, y + 1, x + 10, y + 1), fill=shade(c, 1.1))
            d.line((x + 2, y + 10, x + 11, y + 10), fill=shade(c, 0.82))
    return im


def tile_hill():
    """Raised rocky ground: grassy top lit from the top-left, grey-brown rock face to the south."""
    im = tile_grass(41)
    d = ImageDraw.Draw(im)
    d.polygon([(1, 27), (2, 12), (8, 4), (24, 4), (30, 11), (31, 27)], fill=hexc('#6b5a44'))     # rock face
    for (x0, y0, x1, y1) in ((4, 20, 11, 25), (13, 21, 21, 26), (23, 19, 29, 25)):
        d.rectangle((x0, y0, x1, y1), fill=hexc('#7f6e56'), outline=hexc('#463a2c'))             # boulders in the face
        d.line((x0 + 1, y0 + 1, x1 - 1, y0 + 1), fill=hexc('#a08c70'))
    d.polygon([(2, 17), (3, 11), (9, 5), (23, 5), (29, 10), (30, 17)], fill=hexc('#6e8a3e'))     # grassy top
    d.polygon([(6, 13), (10, 7), (20, 7), (25, 11), (24, 13)], fill=hexc('#88a650'))             # sunlit crest
    d.line((2, 17, 30, 17), fill=hexc('#3e4a22'))
    d.line((2, 12, 8, 4), fill=hexc('#b0c878'))                                                   # rim light
    d.line((1, 27, 31, 27), fill=hexc('#241e14'), width=2)
    return im


def tile_steps():
    im = Image.new('RGBA', (T, T), hexc('#6c645a'))
    d = ImageDraw.Draw(im)
    for i in range(4):
        y = i * 8
        d.rectangle((0, y, 31, y + 5), fill=shade(hexc('#b4aa98'), 1 - i * 0.06))   # tread
        d.rectangle((0, y + 6, 31, y + 7), fill=hexc('#4e483f'))                   # riser shadow
    return im


def tile_fountain():
    im = Image.new('RGBA', (T, T), hexc('#8a8478'))
    d = ImageDraw.Draw(im)
    d.rectangle((0, 0, 31, 31), fill=hexc('#a29a8a'), outline=hexc('#4e483f'))
    d.rectangle((3, 3, 28, 28), fill=hexc('#26557e'), outline=hexc('#3a352e'))
    d.rectangle((4, 4, 27, 8), fill=hexc('#173a5a'))     # rim shadow on the water
    d.line((7, 14, 13, 14), fill=hexc('#7ab0dc')); d.line((15, 22, 23, 22), fill=hexc('#7ab0dc'))
    return im


def tile_rubble():
    im = tile_floor()
    d = ImageDraw.Draw(im)
    r = random.Random(17)
    for _ in range(7):
        x, y = r.randrange(2, 26), r.randrange(4, 26)
        s = r.randrange(3, 7)
        d.polygon([(x, y + s), (x + s // 2, y), (x + s, y + s)], fill=hexc('#7a7380'), outline=hexc('#2e2a34'))
    return im


def tile_house():
    im = Image.new('RGBA', (T, T), hexc('#9a3a2e'))
    d = ImageDraw.Draw(im)
    for row in range(5):
        y = row * 7
        off = 4 if row % 2 else 0
        for col in range(-1, 5):
            x = col * 8 + off
            d.rectangle((x, y, x + 7, y + 6), fill=hexc('#b04a3a'), outline=hexc('#6a2418'))
    return im


def tile_house_front(kind='window'):
    im = Image.new('RGBA', (T, T), hexc('#e8d8b0'))
    d = ImageDraw.Draw(im)
    d.rectangle((0, 0, 31, 3), fill=hexc('#6a4626'))
    d.rectangle((0, 0, 2, 31), fill=hexc('#6a4626')); d.rectangle((29, 0, 31, 31), fill=hexc('#6a4626'))
    d.line((0, 16, 31, 16), fill=hexc('#6a4626'), width=2)
    if kind == 'window':
        d.rectangle((9, 7, 22, 20), fill=hexc('#3a5a8a'), outline=hexc('#5a3a1a'), width=2)
        d.line((15, 7, 15, 20), fill=hexc('#5a3a1a'), width=2)
        d.point((11, 9), fill=hexc('#a8d0f4'))
    elif kind == 'door':
        d.rectangle((8, 8, 23, 31), fill=hexc('#7a4a26'), outline=hexc('#3a2410'), width=2)
        d.point((20, 20), fill=hexc('#f0d060')); d.point((20, 21), fill=hexc('#f0d060'))
    return im


def tile_stall(color='#c8302a'):
    im = tile_cobble()
    d = ImageDraw.Draw(im)
    d.rectangle((2, 14, 29, 28), fill=hexc('#8a5a30'), outline=hexc('#4a2a10'))
    for i in range(4):
        d.rectangle((i * 8, 2, i * 8 + 7, 12), fill=hexc(color) if i % 2 == 0 else hexc('#f4f0e0'))
    d.line((0, 12, 31, 12), fill=hexc('#4a2a10'))
    d.ellipse((6, 16, 12, 21), fill=hexc('#e8b048')); d.ellipse((14, 16, 20, 21), fill=hexc('#d87a30')); d.ellipse((21, 17, 26, 21), fill=hexc('#a8c050'))
    return im


def tile_door():
    im = tile_wall()
    d = ImageDraw.Draw(im)
    d.rectangle((6, 4, 25, 31), fill=hexc('#5a3a1e'), outline=hexc('#221e2a'), width=2)
    for y in (10, 22): d.line((6, y, 25, y), fill=hexc('#2a2a2a'), width=2)
    return im


def tile_dooropen():
    im = tile_floor()
    d = ImageDraw.Draw(im)
    d.rectangle((0, 0, 4, 31), fill=hexc('#4a4458')); d.rectangle((27, 0, 31, 31), fill=hexc('#4a4458'))
    d.polygon([(4, 2), (12, 6), (12, 30), (4, 30)], fill=hexc('#6a6a72'), outline=hexc('#2a2a2a'))  # door swung OUTWARD
    return im


def tile_grate():
    im = tile_water(1, '#1e3a5a', '#2e5a8a')
    d = ImageDraw.Draw(im)
    for x in range(2, 32, 6): d.line((x, 0, x, 31), fill=hexc('#6a6a72'), width=2)
    for y in (4, 27): d.line((0, y, 31, y), fill=hexc('#6a6a72'), width=2)
    return im


def tile_cell():
    im = tile_wall()
    d = ImageDraw.Draw(im)
    d.rectangle((0, 8, 31, 31), fill=hexc('#1a1620'))
    for x in range(3, 32, 6): d.line((x, 8, x, 31), fill=hexc('#8a8a96'), width=2)
    d.line((0, 9, 31, 9), fill=hexc('#8a8a96'), width=2)
    return im


def tile_seal(frame=0):
    im = tile_floor()
    d = ImageDraw.Draw(im)
    c = ['#9a60e0', '#c090ff'][frame]
    d.ellipse((3, 3, 28, 28), outline=hexc(c), width=2)
    d.polygon([(16, 6), (25, 22), (7, 22)], outline=hexc(c))
    d.line((6, 16, 26, 16), fill=hexc('#5a3a8a'))  # cracked
    d.line((14, 4, 18, 28), fill=hexc('#1a1620'), width=2)
    return im


def tile_channel(frame=0):
    return tile_water(frame, '#1e3a5a', '#2e5a8a')


def tile_puddle(frame=0):
    im = tile_floor()
    d = ImageDraw.Draw(im)
    d.ellipse((2, 4, 30, 28), fill=hexc('#2e5a7a'))
    d.line((8 + frame * 2, 12, 14 + frame * 2, 12), fill=hexc('#6aa0c8'))
    for (x, y) in ((6, 18), (20, 8), (16, 22)): d.ellipse((x, y, x + 4, y + 3), fill=hexc('#6a6a72'))
    return im


def tile_extra():
    """Town-only decoration tiles."""
    t = {}
    g = tile_grass(1)
    im = g.copy(); d = ImageDraw.Draw(im)
    d.rectangle((0, 12, 31, 14), fill=hexc('#8a5a30')); d.rectangle((0, 20, 31, 22), fill=hexc('#8a5a30'))
    for x in (2, 15, 28): d.rectangle((x, 8, x + 2, 26), fill=hexc('#6a4020'))
    t['fence'] = im
    im = tile_cobble(); d = ImageDraw.Draw(im)
    d.ellipse((6, 6, 26, 28), fill=hexc('#8a5a30'), outline=hexc('#4a2a10')); d.line((6, 12, 26, 12), fill=hexc('#4a2a10')); d.line((6, 22, 26, 22), fill=hexc('#4a2a10'))
    t['barrel'] = im
    im = tile_cobble(); d = ImageDraw.Draw(im)
    d.rectangle((4, 8, 27, 28), fill=hexc('#a87a40'), outline=hexc('#5a3a10')); d.line((4, 8, 27, 28), fill=hexc('#5a3a10')); d.line((27, 8, 4, 28), fill=hexc('#5a3a10'))
    t['crate'] = im
    im = tile_grass(3); d = ImageDraw.Draw(im)
    for (x, y, c) in ((6, 8, '#e84a6a'), (18, 6, '#f4d040'), (12, 18, '#ffffff'), (24, 20, '#e84a6a'), (5, 24, '#a070e0')):
        d.ellipse((x, y, x + 4, y + 4), fill=hexc(c)); d.point((x + 2, y + 2), fill=hexc('#f4e070'))
    t['flowers'] = im
    im = tile_cobble(); d = ImageDraw.Draw(im)
    d.ellipse((3, 3, 28, 28), fill=hexc('#8a8a92'), outline=hexc('#4a4a52'), width=2); d.ellipse((8, 8, 23, 23), fill=hexc('#1a2a4a'))
    t['well'] = im
    im = tile_road(); d = ImageDraw.Draw(im)
    d.rectangle((14, 10, 17, 30), fill=hexc('#6a4020')); d.rectangle((5, 6, 26, 15), fill=hexc('#a87a40'), outline=hexc('#5a3a10'))
    t['sign'] = im
    im = tile_grass(4); d = ImageDraw.Draw(im)
    d.polygon([(16, 2), (30, 28), (2, 28)], fill=hexc('#c8a868'), outline=hexc('#6a4a20')); d.polygon([(16, 12), (21, 28), (11, 28)], fill=hexc('#3a2a1a'))
    t['tent'] = im
    im = tile_house_front('window'); t['housewin'] = im
    t['housedoor'] = tile_house_front('door')
    im = tile_house_front('door'); d = ImageDraw.Draw(im)
    d.rectangle((0, 0, 31, 31), outline=hexc('#d0c8f0'), width=1); d.line((16, 1, 16, 7), fill=hexc('#f0d060'), width=2); d.line((13, 3, 19, 3), fill=hexc('#f0d060'), width=2)
    t['sanctdoor'] = im
    im = Image.new('RGBA', (T, T), hexc('#6a6a7a')); d = ImageDraw.Draw(im)
    for row in range(5):
        for col in range(5): d.rectangle((col * 7 - (row % 2) * 3, row * 7, col * 7 + 6 - (row % 2) * 3, row * 7 + 6), fill=hexc('#7a7a8c'), outline=hexc('#4a4a5a'))
    t['roofgrey'] = im
    im = tile_road(); d = ImageDraw.Draw(im)
    d.rectangle((0, 0, 31, 31), fill=hexc('#4a4458')); d.rectangle((6, 0, 25, 31), fill=hexc('#2a2430'))
    for y in range(2, 32, 6): d.line((6, y, 25, y), fill=hexc('#5e5870'))
    t['stairs'] = im
    im = tile_cobble(); d = ImageDraw.Draw(im)
    d.rectangle((0, 0, 31, 31), fill=hexc('#5a5a66')); d.rectangle((4, 0, 27, 31), fill=hexc('#7a5a34'), outline=hexc('#3a2a10'), width=2)
    t['gate'] = im
    im = tile_cobble(); d = ImageDraw.Draw(im)
    d.rectangle((2, 10, 29, 26), fill=hexc('#8a5a30'), outline=hexc('#4a2a10')); d.rectangle((2, 8, 29, 12), fill=hexc('#a87040'))
    d.ellipse((6, 4, 14, 11), fill=hexc('#e8c070')); d.ellipse((17, 4, 25, 11), fill=hexc('#d8a050'))
    t['counter'] = im
    im = tile_grass(9); d = ImageDraw.Draw(im)
    d.ellipse((5, 2, 27, 24), fill=hexc('#2f6a2a'), outline=hexc('#1c4018')); d.rectangle((14, 22, 18, 30), fill=hexc('#5a3a20')); d.ellipse((9, 5, 20, 14), fill=hexc('#4a8a3a'))
    t['tree'] = im
    im = Image.new('RGBA', (T, T), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rectangle((3, 10, 28, 29), fill=hexc('#8a5a2a'), outline=OUTLINE[:3], width=2); d.rectangle((3, 6, 28, 13), fill=hexc('#a8703a'), outline=OUTLINE[:3], width=2)
    d.rectangle((14, 11, 17, 16), fill=hexc('#f0d060'))
    t['chest'] = im
    im = Image.new('RGBA', (T, T), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rectangle((3, 14, 28, 29), fill=hexc('#8a5a2a'), outline=OUTLINE[:3], width=2); d.rectangle((3, 4, 28, 10), fill=hexc('#a8703a'), outline=OUTLINE[:3], width=2)
    d.rectangle((6, 14, 25, 18), fill=hexc('#2a1a0a'))
    t['chest_open'] = im
    return t


# ---- variety and decoration: ground variants (picked per cell by the engine), edge fringes, props
def tile_variants():
    t = {}
    for i, seed in enumerate((17, 29, 43)):
        im = tile_grass(seed, variant=(i == 1))
        d = ImageDraw.Draw(im); r = random.Random(seed)
        if i == 0:  # darker clover patch
            cx, cy = r.randrange(8, 24), r.randrange(8, 24)
            d.ellipse((cx - 8, cy - 6, cx + 8, cy + 6), fill=hexc('#416b2f'))
            for _ in range(10):
                x, y = cx + r.randint(-7, 7), cy + r.randint(-5, 5); d.point((x, y), fill=hexc('#5f8f45'))
        if i == 2:  # pebbles and a bare spot
            d.ellipse((5, 18, 17, 26), fill=hexc('#6b6a3e'))
            for (x, y) in ((8, 20), (13, 22), (22, 9)):
                d.ellipse((x, y, x + 3, y + 2), fill=hexc('#9a9484'), outline=hexc('#4a463c'))
        t[f'grass_v{i + 1}'] = im
    for i in range(2):
        im = tile_cobble(); d = ImageDraw.Draw(im); r = random.Random(60 + i)
        if i == 0:  # moss in the joints
            for _ in range(14):
                x, y = r.randrange(0, 32), r.choice((0, 11, 22)); d.point((x, y), fill=hexc('#5a7a3a')); d.point((x + 1, y), fill=hexc('#4a6a30'))
        else:  # a cracked flag
            d.line((5, 3, 9, 7, 7, 10), fill=hexc('#4e483f')); d.line((19, 14, 24, 19), fill=hexc('#4e483f'))
        t[f'cobble_v{i + 1}'] = im
    im = tile_road(); d = ImageDraw.Draw(im)
    for (x, y) in ((6, 14), (20, 4), (25, 26)): d.ellipse((x, y, x + 3, y + 2), fill=hexc('#7a6a50'), outline=hexc('#4e4030'))
    d.ellipse((10, 24, 18, 29), fill=hexc('#8a6e4a'))
    t['road_v1'] = im
    for i in range(2):
        im = tile_floor(); d = ImageDraw.Draw(im)
        if i == 0: d.line((3, 20, 9, 25, 14, 24), fill=hexc('#1e1a24')); d.line((20, 4, 23, 9), fill=hexc('#1e1a24'))
        else:
            for (x, y) in ((17, 18), (19, 19), (21, 18), (18, 20), (23, 21)): d.point((x, y), fill=hexc('#55664a'))
        t[f'floor_v{i + 1}'] = im
    return t


def fringe(side):
    """Grass spilling over the edge of a paved/dirt tile, from the given side (transparent overlay)."""
    im = Image.new('RGBA', (T, T), (0, 0, 0, 0)); d = ImageDraw.Draw(im); r = random.Random(ord(side))
    for i in range(0, 32, 3):
        L = r.randint(2, 5)
        if side == 'n': d.line((i, 0, i + r.randint(-1, 1), L), fill=hexc('#3f6a2e')); d.point((i, L), fill=hexc('#5f8f45'))
        if side == 's': d.line((i, 31, i + r.randint(-1, 1), 31 - L), fill=hexc('#3f6a2e')); d.point((i, 31 - L), fill=hexc('#5f8f45'))
        if side == 'w': d.line((0, i, L, i + r.randint(-1, 1)), fill=hexc('#3f6a2e')); d.point((L, i), fill=hexc('#5f8f45'))
        if side == 'e': d.line((31, i, 31 - L, i + r.randint(-1, 1)), fill=hexc('#3f6a2e')); d.point((31 - L, i), fill=hexc('#5f8f45'))
    return im


def props():
    t = {}
    im = Image.new('RGBA', (T, T), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    for (x, y) in ((10, 20), (14, 19), (18, 21)):
        d.line((x, y, x - 2, y - 6), fill=hexc('#2f5224'), width=2); d.line((x, y, x + 2, y - 7), fill=hexc('#3f6a2e'), width=2); d.point((x + 2, y - 7), fill=hexc('#7fae55'))
    t['prop_tuft'] = im
    im = Image.new('RGBA', (T, T), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.ellipse((9, 21, 23, 26), fill=(0, 0, 0, 70))
    d.ellipse((10, 14, 20, 23), fill=hexc('#8a8478'), outline=hexc('#3e3a32')); d.ellipse((17, 18, 24, 24), fill=hexc('#77715f'), outline=hexc('#3e3a32'))
    d.line((12, 16, 16, 15), fill=hexc('#b8b2a2'))
    t['prop_rocks'] = im
    im = Image.new('RGBA', (T, T), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.ellipse((7, 22, 25, 28), fill=(0, 0, 0, 80))
    d.ellipse((7, 11, 25, 26), fill=hexc('#2c5a26'), outline=hexc('#16301a')); d.ellipse((10, 12, 19, 19), fill=hexc('#447a36')); d.point((13, 14), fill=hexc('#6ea050'))
    for (x, y) in ((11, 20), (20, 16)): d.point((x, y), fill=hexc('#d84a5a'))
    t['prop_bush'] = im
    im = Image.new('RGBA', (T, T), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    for (x, y, c) in ((9, 14, '#f0e070'), (16, 20, '#e8e8f0'), (22, 12, '#c070e0'), (12, 24, '#f0e070')):
        d.line((x, y + 1, x, y + 4), fill=hexc('#3f6a2e')); d.rectangle((x - 1, y - 1, x + 1, y + 1), fill=hexc(c)); d.point((x, y), fill=hexc('#ffffff'))
    t['prop_flowers'] = im
    im = Image.new('RGBA', (T, T), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    for (x, y) in ((8, 10), (20, 18), (13, 24), (24, 7)):
        d.polygon([(x, y), (x + 3, y - 1), (x + 4, y + 1), (x + 1, y + 2)], fill=hexc('#8a6a30'))
    t['prop_leaves'] = im
    im = Image.new('RGBA', (T, T), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    for (x, y) in ((7, 9), (21, 15), (12, 23)):
        d.ellipse((x, y, x + 4, y + 3), fill=hexc('#5a5260'), outline=hexc('#231f28')); d.point((x + 1, y), fill=hexc('#8a8292'))
    t['prop_debris'] = im
    return t


def build_deco():
    """Larger decorations drawn as standing objects (sorted with the characters)."""
    # tall tree: 44x60, trunk base at the bottom centre
    im = Image.new('RGBA', (44, 60), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rectangle((19, 38, 25, 58), fill=hexc('#5a3a20'), outline=OUTLINE[:3]); d.line((20, 40, 20, 56), fill=hexc('#7a5230'))
    d.polygon([(16, 58), (22, 52), (28, 58)], fill=hexc('#4a2e18'))
    for (cx, cy, r, c) in ((22, 26, 19, '#1d4420'), (14, 30, 12, '#1d4420'), (30, 30, 12, '#1d4420')):
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=hexc(c), outline=hexc('#0f2410'))
    for (cx, cy, r, c) in ((19, 21, 13, '#2e6230'), (14, 28, 8, '#2e6230'), (27, 25, 9, '#2a5a2c')):
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=hexc(c))
    for (cx, cy, r) in ((16, 16, 7), (11, 25, 4), (25, 20, 4)):
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=hexc('#4a8a40'))
    d.point((14, 13), fill=hexc('#7ab860')); d.point((24, 17), fill=hexc('#7ab860'))
    d.arc((4, 12, 40, 48), 20, 160, fill=hexc('#13301a'), width=3)  # shade under the canopy
    im.save(out('ui/deco_tree.png')); manifest['ui'].append('deco_tree')
    # street lamp: 16x48
    im = Image.new('RGBA', (16, 48), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rectangle((7, 12, 9, 46), fill=hexc('#2a2630'), outline=OUTLINE[:3]); d.rectangle((4, 44, 12, 47), fill=hexc('#2a2630'))
    d.polygon([(3, 6), (13, 6), (11, 14), (5, 14)], fill=hexc('#f4d070'), outline=OUTLINE[:3]); d.rectangle((4, 3, 12, 6), fill=hexc('#2a2630'))
    im.save(out('ui/deco_lamp.png')); manifest['ui'].append('deco_lamp')
    # soft round shadow and a warm light glow (used with additive blending)
    sz = 64
    yy, xx = np.mgrid[0:sz, 0:sz]
    rr = np.sqrt(((xx - sz / 2 + 0.5) / (sz / 2)) ** 2 + ((yy - sz / 2 + 0.5) / (sz / 2)) ** 2)
    a = np.clip(1 - rr, 0, 1) ** 1.4
    sh = np.zeros((sz, sz, 4), np.uint8); sh[..., 3] = (a * 255).astype(np.uint8)
    Image.fromarray(sh, 'RGBA').save(out('ui/soft_shadow.png')); manifest['ui'].append('soft_shadow')
    gl = np.zeros((sz, sz, 4), np.uint8); gl[..., 0] = 255; gl[..., 1] = 190; gl[..., 2] = 90; gl[..., 3] = (a ** 1.3 * 255).astype(np.uint8)
    Image.fromarray(gl, 'RGBA').save(out('ui/glow.png')); manifest['ui'].append('glow')


def shingles(base, dark, light, seed):
    """Roof shingles: each row lit on top and shaded at the bottom edge, with a few odd tiles."""
    im = Image.new('RGBA', (T, T), hexc(dark)); d = ImageDraw.Draw(im); r = random.Random(seed)
    for row in range(4):
        y = row * 8; off = 4 if row % 2 else 0
        for col in range(-1, 5):
            x = col * 8 + off
            c = shade(hexc(base), r.uniform(0.9, 1.06))
            d.rounded_rectangle((x, y, x + 7, y + 7), 2, fill=c)
            d.line((x + 1, y, x + 6, y), fill=hexc(light))
            d.line((x, y + 6, x + 7, y + 6), fill=hexc(dark)); d.line((x, y + 7, x + 7, y + 7), fill=shade(hexc(dark), 0.7))
    return im



def tile_hub():
    """Highwater (flooded town) tiles: planks, wet roofs, rooftop walkways, steeple, boats, bell, boards, rails."""
    t = {}
    O = hexc('#140c1c')

    def planks(base='#8a6038', seam='#4a301a', light='#b08050', seed=1):
        im = Image.new('RGBA', (T, T), hexc(base)); d = ImageDraw.Draw(im); r = random.Random(seed)
        for y in range(0, T, 8):
            d.line((0, y, T, y), fill=hexc(seam)); d.line((0, y + 1, T, y + 1), fill=hexc(light))
            off = r.randrange(4, 28); d.line((off, y, off, y + 7), fill=hexc(seam))
            for _ in range(3): d.point((r.randrange(T), y + r.randrange(2, 7)), fill=hexc(seam))
        return im
    t['planks'] = planks()
    t['platform'] = planks('#7a7468', '#3a3630', '#a8a294', 3)
    im = t['platform'].copy(); d = ImageDraw.Draw(im); d.rectangle((0, 0, T, 3), fill=hexc('#e8c040')); t['platform'] = im

    def roof(base, dark, light, wet):
        im = shingles(base, dark, light, 9)
        if wet:
            d = ImageDraw.Draw(im)
            d.rectangle((0, 24, T, T), fill=hexc('#2a5a8a')); d.line((0, 24, T, 24), fill=hexc('#9ad0ff'))
            for x in (4, 14, 25): d.line((x, 27, x + 4, 27), fill=hexc('#7ab4e8'))
        return im
    t['roofwet'] = roof('#8a4a3a', '#4a2018', '#b06a50', True)
    im = roof('#6e7080', '#34343e', '#9a9cac', False); d = ImageDraw.Draw(im)
    d.rectangle((6, 0, 25, T), fill=hexc('#8a6038')); d.line((6, 0, 6, T), fill=O); d.line((25, 0, 25, T), fill=O)
    for y in range(2, T, 6): d.line((7, y, 24, y), fill=hexc('#4a301a'))
    t['roofwalk'] = im
    im = Image.new('RGBA', (T, T), (0, 0, 0, 0)); im.alpha_composite(tile_water(0)); d = ImageDraw.Draw(im)
    d.rectangle((7, 0, 9, T), fill=hexc('#7a5030')); d.rectangle((22, 0, 24, T), fill=hexc('#7a5030'))
    for y in range(3, T, 7): d.rectangle((7, y, 24, y + 2), fill=hexc('#9a6a40'), outline=O)
    t['ladder'] = im
    im = tile_water(0).copy(); d = ImageDraw.Draw(im)
    d.polygon([(16, 0), (28, 18), (28, 31), (4, 31), (4, 18)], fill=hexc('#7a7a86'), outline=O)
    d.polygon([(16, 0), (28, 18), (4, 18)], fill=hexc('#4a4a5a'), outline=O)
    d.rectangle((12, 20, 20, 30), fill=hexc('#2a2030'), outline=O); d.line((16, 0, 16, -4), fill=hexc('#e8c040'))
    d.line((14, 4, 18, 4), fill=hexc('#e8c040'), width=2); d.line((16, 1, 16, 8), fill=hexc('#e8c040'), width=2)
    t['steeple'] = im
    im = tile_water(0).copy(); d = ImageDraw.Draw(im)
    d.polygon([(2, 14), (30, 14), (26, 26), (6, 26)], fill=hexc('#a06a3a'), outline=O)
    d.line((4, 17, 28, 17), fill=hexc('#d09a5a')); d.rectangle((14, 2, 16, 14), fill=hexc('#6a4020'))
    d.polygon([(17, 3), (28, 8), (17, 12)], fill=hexc('#f4f0e6'), outline=O)
    d.line((8, 20, 24, 20), fill=hexc('#c02030'), width=2)  # sanctuary red stripe
    t['boat'] = im
    im = t['planks'].copy(); d = ImageDraw.Draw(im)
    d.rectangle((4, 2, 27, 5), fill=hexc('#4a301a'), outline=O); d.line((7, 5, 7, 30), fill=hexc('#4a301a'), width=2); d.line((24, 5, 24, 30), fill=hexc('#4a301a'), width=2)
    d.polygon([(16, 6), (9, 22), (23, 22)], fill=hexc('#d9a441'), outline=O); d.ellipse((10, 6, 22, 16), fill=hexc('#d9a441'), outline=O)
    d.line((11, 12, 14, 18), fill=hexc('#f8dc90')); d.ellipse((14, 21, 18, 25), fill=hexc('#4a301a'))
    t['bell'] = im
    im = t['planks'].copy(); d = ImageDraw.Draw(im)
    d.rectangle((5, 18, 7, 31), fill=hexc('#4a301a')); d.rectangle((24, 18, 26, 31), fill=hexc('#4a301a'))
    d.rectangle((2, 3, 29, 20), fill=hexc('#b48650'), outline=O)
    for y, w in ((7, 20), (11, 14), (15, 18)): d.line((6, y, 6 + w, y), fill=hexc('#2a1a10'))
    d.rectangle((20, 5, 26, 10), fill=hexc('#f4f0e6'), outline=O)
    t['board'] = im
    im = t['planks'].copy(); d = ImageDraw.Draw(im)
    d.rectangle((5, 20, 7, 31), fill=hexc('#4a301a')); d.rectangle((24, 20, 26, 31), fill=hexc('#4a301a'))
    d.rectangle((1, 2, 30, 22), fill=hexc('#24302a'), outline=hexc('#7a5030'))
    for y in (6, 10, 14, 18): d.line((4, y, 4 + (y * 7) % 20 + 6, y), fill=hexc('#d8dcd0'))
    d.line((3, 8, 27, 16), fill=hexc('#8a9a90'))  # a wipe through the names
    t['chalk'] = im
    im = Image.new('RGBA', (T, T), hexc('#5a4a3a')); d = ImageDraw.Draw(im)
    for x in (9, 22): d.rectangle((x, 0, x + 2, T), fill=hexc('#a8acb8')); d.line((x, 0, x, T), fill=hexc('#e0e4ec'))
    for y in range(2, T, 8): d.rectangle((5, y, 26, y + 3), fill=hexc('#6a4a2a'), outline=O)
    for x in (9, 22): d.rectangle((x, 0, x + 2, T), fill=hexc('#a8acb8'))
    t['rails'] = im
    im = tile_water(1).copy(); d = ImageDraw.Draw(im)
    d.rectangle((1, 8, 30, 24), fill=hexc('#7a5030'), outline=O)
    for x in range(4, 30, 6): d.line((x, 9, x, 23), fill=hexc('#4a301a'))
    d.line((0, 4, 31, 4), fill=hexc('#c8b890')); d.rectangle((14, 2, 17, 8), fill=hexc('#4a301a'))
    t['ferry'] = im
    im = t['roofwalk'].copy(); d = ImageDraw.Draw(im)
    d.rectangle((6, 14, 26, 22), fill=hexc('#3a3a44'), outline=O); d.polygon([(2, 14), (10, 10), (24, 10), (30, 14)], fill=hexc('#5a5a66'), outline=O)
    d.rectangle((12, 22, 20, 28), fill=hexc('#3a3a44'), outline=O)
    d.ellipse((22, 2, 30, 10), fill=hexc('#ff8a2a')); d.ellipse((24, 4, 28, 8), fill=hexc('#ffe08a'))
    t['forge'] = im
    im = Image.new('RGBA', (T, T), hexc('#5a4630')); r = random.Random(11); d = ImageDraw.Draw(im)
    for _ in range(40): x, y = r.randrange(T), r.randrange(T); d.point((x, y), fill=hexc(r.choice(['#4a3824', '#6a5438', '#3e2e1e'])))
    for _ in range(3): x, y = r.randrange(4, 26), r.randrange(4, 26); d.ellipse((x, y, x + 6, y + 3), fill=hexc('#3a5a70')); d.line((x + 1, y + 1, x + 3, y + 1), fill=hexc('#8ab4d0'))
    t['mud'] = im
    return t


def build_tiles():
    tiles = {
        'grass': tile_grass(0), 'grass2': tile_grass(5, True), 'road': tile_road(), 'cobble': tile_cobble(), 'floor': tile_floor(),
        'bridge': tile_bridge(), 'woods': tile_woods(0), 'hill': tile_hill(), 'steps': tile_steps(), 'rubble': tile_rubble(),
        'water': tile_water(0), 'water_b': tile_water(1), 'channel': tile_channel(0), 'channel_b': tile_channel(1),
        'ford': tile_ford(0), 'ford_b': tile_ford(1), 'puddle': tile_puddle(0), 'puddle_b': tile_puddle(1),
        'wall': tile_wall(), 'house': tile_house(), 'stall': tile_stall(), 'stall2': tile_stall('#2a6ac8'), 'fountain': tile_fountain(),
        'door': tile_door(), 'dooropen': tile_dooropen(), 'grate': tile_grate(), 'cell': tile_cell(), 'seal': tile_seal(0), 'seal_b': tile_seal(1),
    }
    tiles.update(tile_extra())
    tiles['house'] = shingles('#a8483a', '#5a2018', '#d0705a', 3)
    tiles['roofgrey'] = shingles('#6e7080', '#34343e', '#9a9cac', 4)
    tiles.update(tile_variants())
    tiles.update(tile_hub())
    for side in 'nsew': tiles['fringe_' + side] = fringe(side)
    tiles.update(props())
    names = list(tiles.keys())
    cols = 8
    rows = math.ceil(len(names) / cols)
    atlas = Image.new('RGBA', (cols * T, rows * T), (0, 0, 0, 0))
    frames = {}
    for i, n in enumerate(names):
        x, y = (i % cols) * T, (i // cols) * T
        atlas.alpha_composite(tiles[n].convert('RGBA'), (x, y))
        frames[n] = i
    atlas.save(out('tiles/tiles.png'))
    json.dump({'size': T, 'cols': cols, 'frames': frames}, open(out('tiles/tiles.json'), 'w'), indent=1)
    manifest['tiles'] = names


# --------------------------------------------------------------------------- 5. close-up backgrounds (320x180, drawn 4x in a 1280x720 frame)
BW, BH = 320, 180


def grad(d, top, bot, y0, y1):
    for y in range(y0, y1):
        t = (y - y0) / max(1, y1 - y0 - 1)
        c = tuple(int(top[i] + (bot[i] - top[i]) * t) for i in range(3))
        d.line((0, y, BW, y), fill=c)


def bg_base(sky_top, sky_bot, ground, horizon=96):
    im = Image.new('RGB', (BW, BH))
    d = ImageDraw.Draw(im)
    grad(d, hexc(sky_top), hexc(sky_bot), 0, horizon)
    grad(d, shade(hexc(ground), 0.8), hexc(ground), horizon, BH)
    return im, d


def hills_far(d, color, y, amp, seed):
    r = random.Random(seed)
    pts = [(0, BH)]
    for x in range(0, BW + 20, 20):
        pts.append((x, y - r.randint(0, amp)))
    pts.append((BW, BH))
    d.polygon(pts, fill=hexc(color))


def trees_row(d, y, color, n, seed, size=(10, 18)):
    r = random.Random(seed)
    for i in range(n):
        x = r.randint(-10, BW); s = r.randint(*size)
        d.rectangle((x - 1, y - 2, x + 1, y + 4), fill=hexc('#4a2e18'))
        d.ellipse((x - s // 2, y - s, x + s // 2, y), fill=hexc(color))


def build_backgrounds():
    bgs = {}
    im, d = bg_base('#7ab8f0', '#d0e8f8', '#6aa84a'); hills_far(d, '#8ab88a', 90, 18, 1); hills_far(d, '#5a9a4a', 100, 8, 2)
    for i in range(40):
        x = random.Random(i).randint(0, BW); y = random.Random(i + 50).randint(110, 178); d.line((x, y, x, y - 3), fill=hexc('#3f7a2a'))
    bgs['field'] = im
    im, d = bg_base('#7ab8f0', '#d0e8f8', '#6aa84a'); hills_far(d, '#8ab88a', 90, 18, 3)
    d.polygon([(110, 180), (150, 96), (170, 96), (210, 180)], fill=hexc('#b59565')); d.line((160, 100, 160, 180), fill=hexc('#a8885a'))
    bgs['road'] = im
    im, d = bg_base('#5a8a6a', '#a8c8a0', '#3e6a2e'); trees_row(d, 92, '#2f5a2a', 22, 4, (18, 30)); trees_row(d, 104, '#3f7a34', 14, 5, (24, 40))
    bgs['forest'] = im
    im, d = bg_base('#8ac0f0', '#e0f0f8', '#8a9a4a'); hills_far(d, '#7a8a5a', 70, 30, 6); hills_far(d, '#9aaa5a', 96, 20, 7)
    bgs['hill'] = im
    im, d = bg_base('#7ab8f0', '#d0e8f8', '#4a8ac0', 104); hills_far(d, '#6a9a5a', 96, 10, 8)
    for i in range(30):
        r = random.Random(i + 9); x, y = r.randint(0, BW), r.randint(110, 178); d.line((x, y, x + 8, y), fill=hexc('#8ac0e8'))
    for i in range(10):
        r = random.Random(i + 99); x, y = r.randint(0, BW), r.randint(130, 178); d.ellipse((x, y, x + 12, y + 6), fill=hexc('#8a8478'))
    bgs['river'] = im
    im, d = bg_base('#7ab8f0', '#d0e8f8', '#8a8690', 100)
    for i, x in enumerate(range(0, BW, 52)):
        d.rectangle((x, 40, x + 46, 100), fill=hexc('#e8d8b0')); d.polygon([(x - 4, 42), (x + 23, 18), (x + 50, 42)], fill=hexc('#b04a3a'))
        d.rectangle((x + 16, 64, x + 30, 100), fill=hexc('#7a4a26') if i % 2 else hexc('#3a5a8a'))
    for y in range(104, 180, 8):
        for x in range(-8 + (y // 8 % 2) * 6, BW, 12): d.rectangle((x, y, x + 10, y + 6), outline=hexc('#6a6670'))
    bgs['market'] = im
    im, d = bg_base('#7ab8f0', '#d0e8f8', '#2a5a9a', 110); hills_far(d, '#6a9a5a', 96, 10, 10)
    d.rectangle((0, 120, BW, 180), fill=hexc('#9a6a3a'))
    for x in range(0, BW, 10): d.line((x, 120, x, 180), fill=hexc('#5a3a1a'))
    d.rectangle((0, 112, BW, 120), fill=hexc('#6a4626'))
    bgs['bridge'] = im
    im = Image.new('RGB', (BW, BH), hexc('#15121c')); d = ImageDraw.Draw(im)
    for row in range(12):
        for col in range(12):
            d.rectangle((col * 28 - (row % 2) * 14, row * 9, col * 28 + 26 - (row % 2) * 14, row * 9 + 7), fill=hexc('#2a2634'))
    grad(d, hexc('#2a2634'), hexc('#4a4550'), 104, BH)
    for x in range(20, BW, 70):
        d.rectangle((x, 30, x + 6, 44), fill=hexc('#5a3a1e')); d.ellipse((x - 4, 18, x + 10, 32), fill=hexc('#f0a040')); d.ellipse((x, 22, x + 6, 28), fill=hexc('#fff0a0'))
    bgs['dungeon'] = im
    for k, im in bgs.items():
        im.save(out(f'backgrounds/{k}.png'))
        manifest['backgrounds'].append(k)


# --------------------------------------------------------------------------- 6. effects
def fx_strip(name, n, size, fn):
    strip = Image.new('RGBA', (size * n, size), (0, 0, 0, 0))
    for i in range(n):
        f = Image.new('RGBA', (size, size), (0, 0, 0, 0))
        fn(ImageDraw.Draw(f), i, n, size)
        strip.alpha_composite(f, (i * size, 0))
    strip.save(out(f'fx/{name}.png'))
    manifest['fx'][name] = {'frames': n, 'size': size}


def build_fx():
    def ember(d, i, n, s):
        c = s // 2; r = 4 + i * 4
        for k, col in enumerate(('#ffe080', '#ffa030', '#e04a20', '#8a1a10')):
            rr = max(1, r - k * 3)
            if i > 3: rr = int(rr * (1 + (i - 3) * 0.3))
            d.ellipse((c - rr, c - rr, c + rr, c + rr), outline=hexc(col), width=2 if k else 0, fill=hexc(col) if k == 0 and i < 4 else None)
        for k in range(6):
            a = k * math.pi / 3 + i * 0.4; d.point((c + math.cos(a) * (r + 4), c + math.sin(a) * (r + 4)), fill=hexc('#ffd060'))
    fx_strip('ember', 7, 64, ember)

    def mend(d, i, n, s):
        for k in range(8):
            r = random.Random(k)
            x = r.randint(8, s - 8); y = s - 6 - ((i * 7 + r.randint(0, 20)) % (s - 8))
            col = '#a0ffb0' if k % 2 else '#ffffff'
            d.line((x - 2, y, x + 2, y), fill=hexc(col)); d.line((x, y - 2, x, y + 2), fill=hexc(col))
        d.ellipse((6, s - 14 - i, s - 6, s - 2), outline=hexc('#60e080'))
    fx_strip('mend', 6, 64, mend)

    def drain(d, i, n, s):
        c = s // 2; r = 8 + i * 3
        d.ellipse((c - r, c - r // 2, c + r, c + r // 2), outline=hexc('#b070ff'), width=2)
        d.polygon([(c, c - r // 2 - 6), (c + 8, c), (c, c + r // 2 + 6), (c - 8, c)], outline=hexc('#e0c0ff'))
        d.ellipse((c - 3, c - 3, c + 3, c + 3), fill=hexc('#40106a'))
    fx_strip('drain', 6, 64, drain)

    def hellfire(d, i, n, s):
        for k in range(9):
            r = random.Random(k * 3 + i)
            x = r.randint(4, s - 12); h = r.randint(14, 34) + i * 2
            d.polygon([(x, s), (x + 5, s - h), (x + 10, s)], fill=hexc('#1a0a10' if k % 3 == 0 else '#c01a20' if k % 3 == 1 else '#ff6a20'))
    fx_strip('hellfire', 6, 64, hellfire)

    def hit(d, i, n, s):
        c = s // 2; r = 3 + i * 5
        for k in range(8):
            a = k * math.pi / 4
            d.line((c + math.cos(a) * r * 0.4, c + math.sin(a) * r * 0.4, c + math.cos(a) * r, c + math.sin(a) * r), fill=hexc('#ffffff' if i < 2 else '#ffd060'), width=2)
    fx_strip('hit', 4, 48, hit)

    def slash(d, i, n, s):
        d.arc((4, 4, s - 4, s - 4), 200 + i * 25, 260 + i * 40, fill=hexc('#ffffff'), width=4 - min(3, i))
    fx_strip('slash', 4, 64, slash)

    def sparkle(d, i, n, s):
        c = s // 2; r = 2 + (i % 2) * 2
        d.line((c - r * 2, c, c + r * 2, c), fill=hexc('#fff8c0')); d.line((c, c - r * 2, c, c + r * 2), fill=hexc('#fff8c0'))
    fx_strip('sparkle', 2, 16, sparkle)

    im = Image.new('RGBA', (24, 6), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.line((0, 3, 19, 3), fill=hexc('#8a5a30'), width=2); d.polygon([(19, 0), (24, 3), (19, 6)], fill=hexc('#d8dce4')); d.line((0, 1, 3, 3), fill=hexc('#ffffff'))
    im.save(out('fx/arrow.png'))


# --------------------------------------------------------------------------- 7. UI
def build_ui():
    # cursor (2 frames)
    cur = Image.new('RGBA', (64, 32), (0, 0, 0, 0)); d = ImageDraw.Draw(cur)
    for f in range(2):
        o = f * 32; k = 1 if f else 0
        for (x, y, dx, dy) in ((1 + k, 1 + k, 1, 1), (30 - k, 1 + k, -1, 1), (1 + k, 30 - k, 1, -1), (30 - k, 30 - k, -1, -1)):
            d.line((o + x, y, o + x + dx * 7, y), fill=hexc('#ffffff'), width=3); d.line((o + x, y, o + x, y + dy * 7), fill=hexc('#ffffff'), width=3)
            d.line((o + x, y, o + x + dx * 7, y), fill=hexc('#f0c040'), width=1); d.line((o + x, y, o + x, y + dy * 7), fill=hexc('#f0c040'), width=1)
    cur.save(out('ui/cursor.png'))
    icons = {
        'attack': lambda d: (d.line((6, 26, 24, 8), fill=hexc('#e0e4ec'), width=4), d.line((8, 18, 16, 26), fill=hexc('#c8a040'), width=3)),
        'magic': lambda d: d.polygon([(16, 3), (20, 12), (29, 13), (22, 19), (24, 28), (16, 23), (8, 28), (10, 19), (3, 13), (12, 12)], fill=hexc('#a070ff'), outline=hexc('#ffffff')),
        'item': lambda d: (d.rounded_rectangle((6, 10, 26, 28), 4, fill=hexc('#a8703a'), outline=hexc('#4a2a10'), width=2), d.rectangle((12, 5, 20, 11), outline=hexc('#4a2a10'), width=2)),
        'stay': lambda d: (d.ellipse((6, 6, 26, 26), outline=hexc('#80c0ff'), width=3), d.line((16, 10, 16, 17), fill=hexc('#80c0ff'), width=3), d.line((16, 17, 21, 20), fill=hexc('#80c0ff'), width=3)),
        'gold': lambda d: (d.ellipse((6, 6, 26, 26), fill=hexc('#f0c040'), outline=hexc('#8a6010'), width=2), d.text((12, 9), 'G', fill=hexc('#8a6010'))),
        'eye': lambda d: (d.ellipse((3, 9, 29, 23), fill=hexc('#f4e8e0'), outline=hexc('#8a1a28'), width=2), d.ellipse((11, 9, 21, 23), fill=hexc('#c02030')), d.ellipse((14, 13, 18, 19), fill=hexc('#1a0a10'))),
        'horn': lambda d: (d.polygon([(4, 14), (22, 6), (28, 4), (28, 26), (22, 24), (4, 18)], fill=hexc('#d8b060'), outline=hexc('#6a4a10'))),
        'back': lambda d: (d.line((22, 6, 10, 16), fill=hexc('#ffffff'), width=4), d.line((10, 16, 22, 26), fill=hexc('#ffffff'), width=4)),
        'menu': lambda d: [d.rectangle((6, y, 26, y + 3), fill=hexc('#ffffff')) for y in (8, 15, 22)],
        'talk': lambda d: (d.rounded_rectangle((4, 6, 28, 22), 5, fill=hexc('#ffffff'), outline=hexc('#20202a'), width=2), d.polygon([(10, 21), (8, 28), (16, 21)], fill=hexc('#ffffff'))),
    }
    for name, fn in icons.items():
        im = Image.new('RGBA', (32, 32), (0, 0, 0, 0)); fn(ImageDraw.Draw(im)); im = add_outline(im).crop((1, 1, 33, 33))
        im.save(out(f'ui/icon_{name}.png')); manifest['ui'].append(f'icon_{name}')


# --------------------------------------------------------------------------- 8. app icons, fonts, credits
def build_icons():
    for size, maskable in ((192, False), (512, False), (512, True)):
        bg = Image.new('RGBA', (size, size), hexc('#140e1c'))
        d = ImageDraw.Draw(bg)
        pad = size * (0.18 if maskable else 0.06)
        d.ellipse((pad, pad, size - pad, size - pad), fill=hexc('#2a1a30'), outline=hexc('#c02030'), width=max(2, size // 48))
        fig = still_figs.get('lead_f') or Image.new('RGBA', (10, 10))
        th = int(size * (0.58 if maskable else 0.72))
        f2 = fig.resize((round(fig.width * th / fig.height), th), Image.NEAREST)
        bg.alpha_composite(f2, ((size - f2.width) // 2, int(size * (0.22 if maskable else 0.16))))
        # the coin
        cr = size // 14
        d.ellipse((size * 0.68 - cr, size * 0.26 - cr, size * 0.68 + cr, size * 0.26 + cr), fill=hexc('#f0c040'), outline=hexc('#8a6010'), width=max(1, size // 96))
        name = f"icon-{'maskable-' if maskable else ''}{size}.png"
        bg.save(ROOT / 'public' / 'icons' / name)


def copy_fonts():
    src = ROOT / 'node_modules' / '@fontsource' / 'atkinson-hyperlegible' / 'files'
    dst = OUT / 'fonts'
    dst.mkdir(parents=True, exist_ok=True)
    for w in ('400', '700'):
        f = src / f'atkinson-hyperlegible-latin-{w}-normal.woff2'
        if f.exists(): shutil.copy(f, dst / f'atkinson-{w}.woff2')
    for old in dst.glob('pixelify-*.woff2'): old.unlink()
    lic = ROOT / 'node_modules' / '@fontsource' / 'atkinson-hyperlegible' / 'LICENSE'
    if lic.exists(): shutil.copy(lic, dst / 'OFL-LICENSE.txt')


def preview():
    if not PREVIEW: return
    p = Path(PREVIEW); p.mkdir(parents=True, exist_ok=True)
    # contact sheets
    keys = list(manifest['closeups'].keys())
    sheet = Image.new('RGBA', (CW * 4 * 2, CH * len(keys)), hexc('#30303a'))
    for i, k in enumerate(keys):
        s = Image.open(OUT / f'closeups/{k}.png'); sheet.alpha_composite(s.crop((0, 0, min(s.width, CW * 8), CH)), (0, i * CH))
    sheet.save(p / 'closeups.png')
    spr = Image.new('RGBA', (192 * 6, 192 * math.ceil(len(manifest['sprites']) / 6)), hexc('#30303a'))
    for i, k in enumerate(manifest['sprites']):
        spr.alpha_composite(Image.open(OUT / f'sprites/{k}.png'), ((i % 6) * 192, (i // 6) * 192))
    spr.resize((spr.width * 2, spr.height * 2), Image.NEAREST).save(p / 'sprites.png')
    Image.open(OUT / 'tiles/tiles.png').resize((512, 512 * Image.open(OUT / 'tiles/tiles.png').height // 256), Image.NEAREST).save(p / 'tiles.png')
    pr = Image.new('RGBA', (80 * 8, 80 * math.ceil(len(manifest['portraits']) / 8)), hexc('#30303a'))
    for i, k in enumerate(manifest['portraits']):
        pr.alpha_composite(Image.open(OUT / f'portraits/{k}.png'), ((i % 8) * 80, (i // 8) * 80))
    pr.resize((pr.width * 2, pr.height * 2), Image.NEAREST).save(p / 'portraits.png')
    bg = Image.new('RGB', (BW * 3, BH * 3))
    for i, k in enumerate(manifest['backgrounds']):
        bg.paste(Image.open(OUT / f'backgrounds/{k}.png'), ((i % 3) * BW, (i // 3) * BH))
    bg.save(p / 'backgrounds.png')


if __name__ == '__main__':
    if not STILLS.exists():
        sys.exit('Source art not found. Extract the supplied ZIPs into source-material/ first (see README).')
    heroes_from_stills()
    composed_characters()
    ch2_characters()
    lead_variants()
    map_sprites()
    build_tiles()
    build_backgrounds()
    build_fx()
    build_ui()
    build_deco()
    build_icons()
    copy_fonts()
    json.dump(manifest, open(out('manifest.json'), 'w'), indent=1)
    preview()
    print('assets written:', {k: (len(v) if hasattr(v, '__len__') else v) for k, v in manifest.items()})
