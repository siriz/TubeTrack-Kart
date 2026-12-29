"""Makes public/fonts/*.woff2: display fonts that hold only the letters used in src/ui/lang.js.

Run it after changing words there:
    pip install fonttools brotli
    npm pack @fontsource/titan-one @fontsource/black-han-sans @fontsource/mochiy-pop-one   (unpack each into <dir>/<name>)
    python tools/brand/fonts.py <dir>
"""
import re
import sys
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[2]
SOURCES = {
    'latin': ('titan-one', 'titan-one-latin-400-normal', lambda c: 0x20 <= c < 0x250 or 0x2000 <= c < 0x2100),
    'ko': ('black-han-sans', 'black-han-sans-korean-400-normal', lambda c: 0xAC00 <= c < 0xD7A4 or 0x3131 <= c < 0x318F),
    'ja': ('mochiy-pop-one', 'mochiy-pop-one-japanese-400-normal', lambda c: 0x3000 <= c < 0x3100 or 0x4E00 <= c < 0xA000 or 0xFF00 <= c < 0xFFF0),
}

words = re.sub(r'^\s*//.*$', '', (ROOT / 'src/ui/lang.js').read_text('utf-8'), flags=re.M)
for name, (folder, file, wanted) in SOURCES.items():
    font = TTFont(Path(sys.argv[1]) / folder / 'package/files' / f'{file}.woff2')
    letters = {ord(c) for c in words if wanted(ord(c))}
    if name == 'latin':
        letters |= set(range(0x20, 0x7F))
    missing = letters - set(font.getBestCmap())
    options = subset.Options(flavor='woff2', layout_features=['kern', 'palt'], name_IDs=[0, 13, 14])  # keeps copyright and licence
    job = subset.Subsetter(options)
    job.populate(unicodes=letters)
    job.subset(font)
    font.flavor = 'woff2'
    out = ROOT / 'public/fonts' / f'display-{name}.woff2'
    out.parent.mkdir(exist_ok=True)
    font.save(out)
    print(out.name, len(letters), 'letters', out.stat().st_size, 'bytes', 'missing:', ''.join(map(chr, sorted(missing))) or 'none')
