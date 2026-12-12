"""Score the Beuk editor against planted mistakes, blind: the editor's findings were made without the key.

    python -I -X utf8 tools/blog/editor/score.py <findings.json> <key.json> [--base base] [--out report.json]

findings.json maps a draft's name to its findings (beuk_editor.py --json), the clean base article included.
key.json lists one planted mistake per mutant (file, family, kind, planted, base, removed, why).

A mutant differs from the base in one place, so its NEW findings are those the base does not have. Per mutant:
- caught: a new finding points at the planted text (its "where" overlaps it), or, for a removal or a whole-article
  mistake, a new shape finding or a new finding with no place (a count, a length);
- flagged elsewhere: new findings, none pointing at the mistake (the editor saw a change, not the mistake);
- missed: no new finding at all."""
import argparse, collections, json, re

def norm(t):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", t or "")).strip().lower().strip(".")

def shingles(t, n=4):
    w = re.findall(r"[\w$£€%.,']+", norm(t))
    return {" ".join(w[i:i + n]) for i in range(max(0, len(w) - n + 1))} or ({" ".join(w)} if w else set())

def points_at(where, planted):
    a, b = norm(where), norm(planted)
    if not a or not b:
        return False
    return a in b or b in a or bool(shingles(a) & shingles(b))

def key_of(f):
    return (f["check"], f["where"], f["message"])

def main():
    a = argparse.ArgumentParser()
    a.add_argument("findings"); a.add_argument("key"); a.add_argument("--base", default="base"); a.add_argument("--out")
    o = a.parse_args()
    F = json.load(open(o.findings, encoding="utf-8"))
    K = json.load(open(o.key, encoding="utf-8"))
    base = collections.Counter(key_of(f) for f in F[o.base] if not f["check"].startswith("skipped."))
    rows = []
    for k in K:
        name = k["file"].replace(".post.html", "")
        # A finding the clean article also has, whose text changed only because the planted edit sits inside it
        # (a whole paragraph quoted as "where"), is the same finding: undo the edit before comparing.
        # (Found in round 1, 2026-12-06: three "catches" were the base's own figures flag on an edited paragraph.)
        def undo(f):
            w = f["where"]
            if not k.get("removed") and k["planted"] and k["planted"] in w:
                w = w.replace(k["planted"], k["base"])
            return (f["check"], w, f["message"])
        got = collections.Counter(undo(f) for f in F.get(name, []) if not f["check"].startswith("skipped."))
        new = [dict(check=c, where=w, message=m) for (c, w, m), n in (got - base).items() for _ in range(n)]
        at = [f for f in new if points_at(f["where"], k["planted"]) or points_at(f["where"], k.get("base", ""))]
        # A whole-article finding (no sentence to point at) answers a removal, a shape mistake, or a mistake in the
        # front matter (readMinutes), which has no sentence either. (Round 1: a readMinutes catch filed "elsewhere".)
        in_front = bool(k["planted"]) and not k.get("removed") and re.match(r"^\w+: ", k["planted"]) is not None
        if k.get("removed") or not at:
            at += [f for f in new if f not in at and (f["check"].startswith("shape.") or not f["where"])
                   and (k.get("removed") or k.get("family") == "shape" or in_front)]
        verdict = "caught" if at else ("flagged elsewhere" if new else "missed")
        rows.append({**k, "verdict": verdict, "by": sorted({f["check"] for f in at}), "new_findings": len(new),
                     "elsewhere": [f"{f['check']}: {f['where'][:80]}" for f in new if f not in at][:4]})
    fam = collections.defaultdict(collections.Counter)
    for r in rows:
        fam[r["family"]][r["verdict"]] += 1
    total = collections.Counter(r["verdict"] for r in rows)
    print(f"{len(rows)} planted: caught {total['caught']}, flagged elsewhere {total['flagged elsewhere']}, missed {total['missed']}")
    print(f"noise on the clean article: {sum(base.values())} findings")
    for f, c in sorted(fam.items()):
        print(f"  {f:10} caught {c['caught']:2}  elsewhere {c['flagged elsewhere']:2}  missed {c['missed']:2}")
    for r in rows:
        mark = {"caught": "ok  ", "flagged elsewhere": "ELSE", "missed": "MISS"}[r["verdict"]]
        print(f"{mark} {r['file'][:12]:12} {r['family']:8} {r['kind'][:40]:40} {', '.join(r['by'])}")
    if o.out:
        json.dump(rows, open(o.out, "w", encoding="utf-8"), indent=1, ensure_ascii=False)

if __name__ == "__main__":
    main()
