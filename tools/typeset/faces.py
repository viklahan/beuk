#!/usr/bin/env python3
"""client/assets/typeset/faces.json and print/*.woff2: what the studio's web fonts lack to set a page as the PDF does.

1. The hyphen. The engine measures a divided word's hyphen with the character the PDF prints, U+2010. The studio's web
   fonts are Google's subsets, and none of them holds it (their unicode-range names it, the file has no glyph), so in
   the studio the engine fell back to "-" and up to 3% of a book's lines came out other than in the PDF. For every face
   the studio and the renderer share: a font of that one glyph.
2. The families whose web files are cut from another master than the renderer's (PRINT). Three stand at another optical
   size and are up to 3.5% wider or narrower: a book in Source Serif 4 had other lines on every page. The rest differ by
   a 64th of a pixel in some words, enough to turn one near tie in a few thousand lines (Glinda of Oz, 5 x 8, Merriweather:
   one paragraph). The set pages are measured and drawn in the renderer's own files, as they are.

    python3 tools/typeset/faces.py [the renderer's fonts, default /usr/share/fonts/truetype/beuk]

Run it when deploy/renderer/fonts.lock changes (the fonts: node deploy/renderer/fetch-fonts.mjs), and measure PRINT again:
tools/typeset/parity.mjs on a book set in each family; one whose lines differ from the PDF's belongs in PRINT. Needs
fontTools and brotli. The fonts are under the SIL Open Font License 1.1
(client/assets/fonts/README.md lists them); so are these files."""
import base64
import io
import json
import re
import sys
from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont

REPO = Path(__file__).resolve().parents[2]
PRINT = ('Cinzel', 'Cormorant Garamond', 'Literata', 'Merriweather', 'Montserrat', 'Newsreader', 'Oswald', 'Playfair Display', 'Source Sans 3', 'Source Serif 4')
SRC = Path(sys.argv[1] if len(sys.argv) > 1 else '/usr/share/fonts/truetype/beuk')
css = ''.join((REPO / 'client/assets/fonts' / f).read_text() for f in ('fonts.css', 'fonts-scripts.css', 'fonts-display.css'))
studio = set(re.findall(r"font-family:\s*['\"]?([^;'\"]+)['\"]?;", css))

out = []
to = REPO / 'client/assets/typeset/faces.json'
prints = to.parent / 'print'
prints.mkdir(parents=True, exist_ok=True)
for old in prints.glob('*.woff2'):
    old.unlink()
for p in sorted(SRC.glob('*/*.ttf')):
    m = re.match(r'^(.*)-(normal|italic)-(\d+)\.ttf$', p.name)
    if not m or m[1].replace('_', ' ') not in studio:
        continue
    font = TTFont(p, recalcTimestamp=False)
    if m[1].replace('_', ' ') in PRINT:  # whole, nothing in it recalculated
        font.flavor = 'woff2'
        font.save(prints / (p.stem + '.woff2'), reorderTables=False)
        out.append({'family': m[1].replace('_', ' '), 'style': m[2], 'weight': m[3], 'file': f'print/{p.stem}.woff2'})
        continue
    if 0x2010 not in font.getBestCmap():
        continue
    o = Options()
    o.layout_features = []
    o.name_IDs = [0, 13, 14]  # the copyright and the licence stay with it
    o.hinting = False
    o.notdef_outline = True
    s = Subsetter(o)
    s.populate(unicodes=[0x2010])
    s.subset(font)
    b = io.BytesIO()
    font.save(b)
    out.append({'family': m[1].replace('_', ' '), 'style': m[2], 'weight': m[3], 'data': base64.b64encode(b.getvalue()).decode()})

to.write_text('[\n' + ',\n'.join(json.dumps(x, ensure_ascii=True) for x in out) + '\n]\n')
print(f'{len(out)} faces, {to.stat().st_size} bytes')
