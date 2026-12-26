"""Score Aris on the planted-error chapters.

    python score_planted.py flags.jsonl --clean-words 41250

flags.jsonl holds one flag per line, exactly as Aris raised it:
    {"copy": "planted", "chapter": "Chapter 5", "kind": "injury", "quote": "She lifted the trunk with both hands."}
"copy" is "clean" or "planted". The right answers come from the Planted errors
sheet. A planted error counts as caught only when the chapter, the kind and the
sentence all match, so a lucky flag elsewhere in the chapter earns nothing.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from pathlib import Path

from aris_train import find_sheet

KINDS = ["knows too early", "object", "injury", "position", "voice"]


def plain(text) -> str:
    text = str(text or "").lower().replace("’", "'").replace("‘", "'")
    return " ".join(re.findall(r"[\w']+", text))


def same_place(a: str, b: str) -> bool:
    """One quote sits inside the other, and the shorter is at least four words."""
    a, b = sorted((plain(a), plain(b)), key=len)
    return bool(a) and (a == b or (len(a.split()) >= 4 and f" {a} " in f" {b} "))


def read_planted(path: Path) -> list[dict]:
    from openpyxl import load_workbook
    sheet = load_workbook(path, data_only=True, read_only=True)["Planted errors"]
    out = []
    for r in sheet.iter_rows(min_row=2, max_col=5, values_only=True):
        if r[0] and r[0] != "E00" and r[3]:
            if r[1] not in KINDS or not r[2]:
                sys.exit(f"{r[0]}: needs a kind from the list and a chapter.")
            out.append({"id": r[0], "kind": r[1], "chapter": plain(r[2]), "quote": r[3]})
    return out


def read_flags(path: Path) -> list[dict]:
    out = []
    for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip():
            continue
        f = json.loads(line)
        if f.get("copy") not in ("clean", "planted") or f.get("kind") not in KINDS or not f.get("quote") or not f.get("chapter"):
            sys.exit(f"Line {n}: needs copy (clean or planted), kind, chapter and quote.")
        out.append({**f, "chapter": plain(f["chapter"])})
    return out


def score(planted: list[dict], flags: list[dict], clean_words: int) -> dict:
    caught, right, wrong = set(), Counter(), Counter()
    for f in (f for f in flags if f["copy"] == "planted"):
        hits = [p["id"] for p in planted if p["kind"] == f["kind"] and p["chapter"] == f["chapter"]
                and same_place(p["quote"], f["quote"])]
        caught.update(hits)
        (right if hits else wrong)[f["kind"]] += 1
    false = Counter(f["kind"] for f in flags if f["copy"] == "clean")
    out = {}
    for k in KINDS + ["all"]:
        pick = lambda c: sum(c.values()) if k == "all" else c[k]
        mine = [p for p in planted if k in ("all", p["kind"])]
        shown = pick(right) + pick(wrong)
        out[k] = {"planted": len(mine), "caught": sum(p["id"] in caught for p in mine), "flags": shown,
                  "right": pick(right), "false_per_10k": pick(false) * 10000 / clean_words}
        r = out[k]
        r["passes"] = bool(r["planted"] and shown and r["caught"] * 2 >= r["planted"]
                           and r["right"] * 10 >= shown * 7 and r["false_per_10k"] <= 1)
    return out


def main():
    ap = argparse.ArgumentParser(description="Score Aris on the planted-error chapters.")
    ap.add_argument("flags", type=Path)
    ap.add_argument("--clean-words", type=int, required=True, help="total words in the clean chapters")
    ap.add_argument("--sheet", type=Path, help="the labelling sheet, if it is not in this folder")
    opt = ap.parse_args()
    if opt.clean_words < 1:
        ap.error("--clean-words must be the real word count")
    planted = read_planted(opt.sheet or find_sheet())
    if not planted:
        sys.exit("The Planted errors sheet is still empty.")
    print(f"{'Kind':<16}{'Caught':>10}{'Flags right':>14}{'False per 10,000':>19}  Bar")
    for k, r in score(planted, read_flags(opt.flags), opt.clean_words).items():
        print(f"{k:<16}{str(r['caught']) + ' of ' + str(r['planted']):>10}{str(r['right']) + ' of ' + str(r['flags']):>14}"
              f"{r['false_per_10k']:>19.2f}  {'passes' if r['passes'] else 'not yet'}")
    print("\nThe bar: half the planted errors caught, 7 flags in 10 right, 1 false flag at most per 10,000 clean words.")
    print("With four errors of each kind, a pass here is a first sign, not proof.")


if __name__ == "__main__":
    main()
