#!/usr/bin/env python3
"""The table of Unicode's Bidi_Class in src/typeset/bidi.ts: `python3 tools/typeset/bidi.py` prints it.

Runs of one class, one after another from U+0000, as "<class letter><length>", the length in base 36 and left out for 1. The
data is Unicode's (UnicodeData.txt, by way of Python's unicodedata), whose version is printed with it; what stands after
the last run is left to right."""
import sys
import unicodedata

LETTER = {'R': 'R', 'AL': 'A', 'EN': 'E', 'ES': 'P', 'ET': 'T', 'AN': 'N', 'CS': 'C', 'NSM': 'M', 'BN': 'Z', 'B': 'B', 'S': 'S',
          'WS': 'W', 'ON': 'O', 'LRE': 'X', 'LRO': 'X', 'RLE': 'X', 'RLO': 'X', 'PDF': 'X', 'LRI': 'X', 'RLI': 'X', 'FSI': 'X', 'PDI': 'X'}
D = '0123456789abcdefghijklmnopqrstuvwxyz'


def b36(n):
    out = ''
    while True:
        out, n = D[n % 36] + out, n // 36
        if not n:
            return out


runs, last = [], None
for cp in range(0x110000):
    c = LETTER.get(unicodedata.bidirectional(chr(cp)))
    if cp >= 0xE0000 and c:
        c = 'M' if 0xE0100 <= cp <= 0xE01EF else 'Z'
    if c and last and last[0] == c and last[1] + last[2] == cp:
        last[2] += 1
    elif c:
        last = [c, cp, 1]
        runs.append(last)
out, at = '', 0
for c, cp, n in runs:
    for k, m in (('L', cp - at), (c, n)):
        out += k + (b36(m) if m > 1 else '') if m else ''
    at = cp + n
print(out)
print('Unicode', unicodedata.unidata_version, len(runs), 'runs', len(out), 'characters', file=sys.stderr)
