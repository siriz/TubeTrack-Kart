"""Draws public/logo.svg and public/icon.svg (letters as outlines, so no font is needed to show them).

    python tools/brand/logo.py <titan-one-latin-400-normal.woff2>
"""
import math
import sys
from pathlib import Path
from fontTools.misc.transform import Transform
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[2]
font = TTFont(sys.argv[1])
glyphs, cmap, em = font.getGlyphSet(), font.getBestCmap(), font['head'].unitsPerEm
INK, RED, GOLD = '#1b1240', '#ff2f4b', '#ffd21f'


def path(char, x, y, size, turn=0.0):
    """Outline of one letter with its lower left corner at (x, y), turned about its middle."""
    glyph, k = glyphs[cmap[ord(char)]], size / em
    cx, cy = glyph.width / 2, 350
    m = Transform().translate(x + cx * k, y - cy * k).rotate(math.radians(turn)).scale(k, -k).translate(-cx, -cy)
    pen = SVGPathPen(glyphs, lambda v: f'{v:.1f}'.rstrip('0').rstrip('.'))
    glyph.draw(TransformPen(pen, m))
    return pen.getCommands(), glyph.width * k


def word(text, x, y, size, turns, lifts, gap=0.0):
    out = []
    for c, turn, lift in zip(text, turns, lifts):
        if c == ' ':
            x += size * 0.2
            continue
        d, w = path(c, x, y - lift, size, turn)
        out.append(d)
        x += w + gap
    return out, x


def road(x, y, w, h):
    """The A of KART: a road running to the horizon."""
    top, foot = w * 0.30, w
    a = f'M{x + (w - top) / 2:.1f} {y - h:.1f}h{top:.1f}L{x + foot:.1f} {y}H{x:.1f}z'
    mid = x + w / 2
    dash = ''.join(f'M{mid - q1:.1f} {y - h * b:.1f}h{2 * q1:.1f}L{mid + q0:.1f} {y - h * a0:.1f}h{-2 * q0:.1f}z'
                   for a0, b, q0, q1 in ((0.06, 0.34, 9, 6.4), (0.46, 0.66, 5.6, 4.2), (0.75, 0.9, 3.6, 2.8)))
    edge = (f'M{x + (w - top) / 2:.1f} {y - h:.1f}h{top * .2:.1f}L{x + w * .15:.1f} {y}H{x:.1f}z'
            f'M{x + (w + top) / 2:.1f} {y - h:.1f}h{-top * .2:.1f}L{x + w * .85:.1f} {y}H{x + w:.1f}z')
    return a, edge, dash


top, _ = word('TUBE TRACK', 100, 128, 104, [-7, 3, -3, 4, 0, -4, 3, -3, 4, -4], [0, 5, 0, 4, 0, 3, 7, 2, 6, 0], -1)
k, x = word('K', 96, 318, 232, [-5], [0], 0)
ax, aw = x - 6, 168
a, edge, dash = road(ax, 318, aw, 166)
rt, end = word('RT', ax + aw - 8, 318, 232, [3, -4], [0, 6], -2)
low, line = ' '.join([*k, *rt]), ' '.join(top)
every = f'{line} {low} {a}'
checks = ''.join(f'<path d="M{i * 22} {j * 22}h22v22h-22z"/>' for i in range(26) for j in range(2) if (i + j) % 2)
streaks = ''.join(f'<path d="M{x0} {y0}h{l}l-9 {h}H{x0 - 6}z" fill="{c}"/>' for x0, y0, l, h, c in
                  ((6, 196, 92, 15, GOLD), (30, 226, 62, 13, '#fff'), (-4, 252, 88, 17, RED), (38, 284, 46, 12, GOLD)))
svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="-12 8 836 380" role="img" aria-label="TubeTrack Kart">
<defs>
<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff27a"/><stop offset=".48" stop-color="#ffd21f"/><stop offset=".52" stop-color="#ffb000"/><stop offset="1" stop-color="#ff7a00"/></linearGradient>
<linearGradient id="r" gradientUnits="userSpaceOnUse" x1="0" y1="150" x2="0" y2="322"><stop offset="0" stop-color="#ff7d6b"/><stop offset=".46" stop-color="#ff3a4e"/><stop offset=".52" stop-color="#f0183a"/><stop offset="1" stop-color="#b8063a"/></linearGradient>
<linearGradient id="w" gradientUnits="userSpaceOnUse" x1="0" y1="40" x2="0" y2="136"><stop offset="0" stop-color="#fff"/><stop offset=".5" stop-color="#eaf7ff"/><stop offset=".54" stop-color="#a9e2ff"/><stop offset="1" stop-color="#4fc0ff"/></linearGradient>
<clipPath id="c"><path d="M0 0h572v44H0z"/></clipPath>
</defs>
<g transform="skewX(-9) translate(44 0)" stroke-linejoin="round" stroke-linecap="round">
<g transform="translate(176 322)"><path d="M-6 -6h584v56H-6z" fill="{INK}" transform="translate(5 7)"/><path d="M0 0h572v44H0z" fill="#fff"/><g fill="{INK}" clip-path="url(#c)">{checks}</g><path d="M0 0h572v44H0z" fill="none" stroke="{INK}" stroke-width="9"/></g>
<g stroke="{INK}" stroke-width="8" paint-order="stroke">{streaks}</g>
<path d="{every}" transform="translate(9 13)" fill="{INK}" stroke="{INK}" stroke-width="40"/>
<path d="{every}" fill="{INK}" stroke="{INK}" stroke-width="40"/>
<path d="{every}" fill="#fff" stroke="#fff" stroke-width="24"/>
<path d="{every}" fill="{INK}" stroke="{INK}" stroke-width="11"/>
<path d="{line}" fill="url(#w)"/><path d="{low}" fill="url(#r)"/>
<path d="{a}" fill="#4b4a78"/><path d="{edge}" fill="url(#g)"/><path d="{dash}" fill="#fff"/>
</g></svg>
'''
(ROOT / 'public/logo.svg').write_text(svg, 'utf-8')

a, edge, dash = road(9, 55, 46, 46)
dash = 'M30.6 47h2.800l.7 8h-4.200zM30.900 35h2.200l.4 7h-3zM31.200 25h1.600l.3 5.500h-2.200zM31.400 17h1.200l.2 4.500h-1.600z'
(ROOT / 'public/icon.svg').write_text(
    f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="15" fill="{INK}"/><rect x="4" y="4" width="56" height="56" rx="11" fill="#2bb7ff"/>'
    f'<path d="{a}" fill="#fff" stroke="{INK}" stroke-width="7" stroke-linejoin="round"/><path d="{a}" fill="#4b4a78"/><path d="{edge}" fill="{RED}"/><path d="{dash}" fill="{GOLD}"/></svg>\n', 'utf-8')
print('logo.svg', (ROOT / 'public/logo.svg').stat().st_size, 'bytes; right edge of KART', round(end))
