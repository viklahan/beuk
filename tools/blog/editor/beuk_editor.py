"""The Beuk editor, version 0: checks a blog article (a stored post.html) against the Beuk editor prompt.

    python -I -X utf8 tools/blog/editor/beuk_editor.py <draft post.html>... --original <post.html>
        [--prompts <image-prompts.md>] [--previous-closer "<heading>"] [--hemingway] [--json <out.json>]

What it checks:
- shape: lede introduction, pull quote, 3-4 body sections, conclusion, rotating closer, length, figures
- voice: orders to the reader, advice labels, first-person phrases
- facts, against the original: new numbers and names, dropped qualifiers, figures and names that never stand
  together in the original, survey results read as cause, new certainty
- prose: weak openers, "So" openers, LanguageTool (en-GB), write-good, Hemingway Editor

Each finding is {"check", "where", "message"}: something for a person to read. The facts checks flag what a
person must confirm against the sources; a flag there is not a verdict, and no flag there is not proof.

The tools are env seams: LANGUAGETOOL_URL (default http://localhost:8081), WRITE_GOOD (the write-good bin),
PLAYWRIGHT_CORE (for --hemingway). A tool that is not there is reported as skipped, never as a pass.

Written 2026-12-06 from the passive-income rewrite (V: "plant inaccuracies and mistakes and make it learn from
them"); calibrated blind against planted mistakes, see tools/blog/editor/calibration/."""
import argparse, html, itertools, json, os, re, subprocess, sys, tempfile, urllib.parse, urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent

# ---------------------------------------------------------------- reading the article

def load(path):
    raw = Path(path).read_text(encoding="utf-8")
    fm_txt, body = raw[4:].split("\n---\n", 1) if raw.startswith("---\n") else ("", raw)
    fm = dict(re.findall(r"^(\w+): (.*)$", fm_txt, re.M))
    body = body.split('<section class="sources">')[0]
    body = re.sub(r"<sup\b.*?</sup>", "", body, flags=re.S)
    return fm, body

def text(h):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", h))).strip()

MULTI = ("<aside", "<blockquote", "<ul", "<ol", "<table", "<div")

def blocks(body):
    out, cur, close = [], [], None
    for line in body.split("\n"):
        if not line.strip():
            continue
        if close:
            cur.append(line)
            if line.strip().startswith(close):
                out.append("\n".join(cur)); cur, close = [], None
            continue
        tag = next((t for t in MULTI if line.startswith(t)), None)
        if tag and f"</{tag[1:]}>" not in line:
            cur, close = [line], f"</{tag[1:]}>"
        else:
            out.append(line)
    if cur:
        out.append("\n".join(cur))
    return out

def sections(bl):
    intro, secs = [], []
    for b in bl:
        m = re.match(r"<h2>(.*?)</h2>$", b)
        if m:
            secs.append([text(m.group(1)), []])
        elif secs:
            secs[-1][1].append(b)
        else:
            intro.append(b)
    return intro, secs

def is_p(b):
    return re.match(r"<p[ >]", b) is not None

def sentences(t):
    return [x for x in re.split(r"(?<=[.!?])\s+(?=[A-Z“\"(])", t.strip()) if x]

def sentence_at(t, offset):
    start = 0
    for s in sentences(t):
        i = t.find(s, start)
        if i <= offset < i + len(s) + 1:
            return s
        start = i + len(s)
    return t[max(0, offset - 60): offset + 60]

def excerpt_text(body):
    return " ".join(text(x) for x in re.findall(r'<blockquote class="excerpt">(.*?)</blockquote>', body, re.S))

def reading_text(body):
    """What a reader reads, one block per paragraph: headings, paragraphs, list items, the pull quote, captions.
    Not the freebie prompt (quoted material, exempt from the sentence checks), not tables, not sources."""
    s = re.sub(r'<blockquote class="excerpt">.*?</blockquote>', "", body, flags=re.S)
    s = re.sub(r"<(table|cite)\b.*?</\1>", "", s, flags=re.S)
    parts = re.findall(r"<(h2|p|li|figcaption)\b[^>]*>(.*?)</\1>", s, flags=re.S)
    return "\n\n".join(t for t in (text(x) for _, x in parts) if t)

# ---------------------------------------------------------------- the rules

CLOSERS = [("before", r"^Before (?:you|your|last)\b"), ("tonight", r"^Try this tonight\b"),
           ("tldr", r"^TL;?DR\b"), ("freebie", r"^Freebie\b")]

def closer_kind(h):
    return next((k for k, rx in CLOSERS if re.match(rx, h or "", re.I)), None)

WORDS_MIN, WORDS_MAX = 800, 1100
# Measured 2026-12-06: the live passive-income article V called "too much math" ran 6.9 figures per 100 words;
# the restructured one he approved runs 4.1. Its densest paragraph holds 10 (flagged on purpose).
FIGURES_PER_100_WORDS, FIGURES_PER_PARAGRAPH = 5.0, 7
NUM = re.compile(r"(?<![A-Za-z])[$£€]?\d[\d,]*(?:\.\d+)?%?(?![A-Za-z])")  # not the 2 in Draft2Digital

def figures(t):
    t = re.sub(r"\b\d+:\d+\b", "", t)
    return [n for n in (x.rstrip(",.") for x in NUM.findall(t)) if not re.fullmatch(r"(?:19|20)\d\d", n)]

VERBS = set("""keep ask write decide check choose open count read put set price take give use treat run work make
fix send tell pick add do let push switch look notice start invite paste list upload compare plan teach rebuild clear
centre center underline study copy force download unzip note record offer match comment flag know revise finish
apply call find ship be avoid consider try remember buy publish judge route enrol enroll leave turn get stop go think
aim embed test save export prefer hire budget reserve register proof build design size cut drop skip spend sell
label mark name include exclude change move place type justify hyphenate indent split join trust ignore replace
email post share print order space pair limit reduce raise lower increase expect wait follow""".split())
LEAD = r"(?:(?:So|Then|Instead|First|Second|Third|Finally|Also|Now|Above all|In short|Here is what I would \w+:|I would suggest this:)\s*,?\s*)?"
COND = r"(?:(?:If|When|Before|Once|For|After|Until|Where|Whatever|Whichever|While|In)\b[^,]{0,120},\s*)?"
NEG = r"(?:(?:Do not|Don't|Never|Always|Please)\s+)?"
IMP = re.compile(r"^\s*" + LEAD + COND + NEG + r"([A-Za-z]+)\b", re.I)
ORDER_PHRASE = re.compile(r"\byou (?:should|need to|have to|ought to|must)\b|\bmake sure\b|\bbe sure to\b|\bit pays to\b|"
                          r"\bI would (?:also )?(?:advise|suggest|recommend)\b|\baccording to me, you\b|\bmy advice\b", re.I)

def is_order(s):
    if ORDER_PHRASE.search(s):
        return True
    m = IMP.match(s)
    if not m or m.group(1).lower() not in VERBS:
        return False
    if re.match(r"^\s*(Say|Suppose|Let's)\b", s):
        return False
    return not re.match(r"^(is|are|was|were|has|have|can|will|matters|means|pays|costs)\b", s[m.end():].lstrip())

LABEL = re.compile(r"\bmy advice\b|\bin my (?:experience|view|opinion)\b|\baccording to me\b|"
                   r"\bI would (?:also )?(?:advise|suggest|recommend)\b|\bhere is what I would\b|\bmy (?:tip|suggestion|recommendation)\b", re.I)
FIRST_PERSON = re.compile(r"\b(?:I|I'm|I've|I'd|my|me|mine|myself)\b")

HEDGE = re.compile(r"\b(?:about|approximately|around|roughly|nearly|almost|up to|at least|at most|more than|less than|"
                   r"fewer than|over|under|median|average|estimate[sd]?|typically|usually|often|original|a little over|"
                   r"just over|close to|some|many|most|may|might|could|probably|likely|count|tracker)\b", re.I)
SURVEY = re.compile(r"\bsurvey|\bmedians?\b|\brespondents?\b|\breported\b|\bstudy\b", re.I)
CAUSE = re.compile(r"\bbecause\b|\bcaus(?:e|es|ed|ing)\b|\blead(?:s)? to\b|\bled to\b|\bresult(?:s|ed)? in\b|\bthanks to\b|"
                   r"\bdue to\b|\bwhich is why\b|\bthat is why\b|\bexplains?\b|\bdrives?\b|\bproduces?\b|\bmakes? (?:them|authors)\b", re.I)
ABSOLUTE = re.compile(r"\bguarantee[sd]?\b|\bcertainly\b|\bdefinitely\b|\bprove[sdn]?\b|\balways\b|\bwithout fail\b|"
                      r"\bevery (?:author|writer)\b|\ball (?:authors|writers)\b|\bno doubt\b|\bundoubtedly\b|\bobviously\b|"
                      r"\bclearly\b|\bof course\b|\binevitabl[ey]\b|\bsurely\b", re.I)
CAP = re.compile(r"(?<![.!?:] )(?<!^)\b[A-Z][A-Za-z0-9+&]*[A-Za-z+](?:\.com)?(?:(?: &)? [A-Z][A-Za-z0-9+&]*[A-Za-z+])*")

# ---------------------------------------------------------------- the checks

def find(check, where, message):
    return {"check": check, "where": where, "message": message}

def check_shape(fm, body, prompts_text, previous_closer):
    out = []
    intro, secs = sections(blocks(body))
    secs = [s for s in secs if s[0] != "Sources"]
    intro_ps = [b for b in intro if is_p(b)]
    if not intro or not intro[0].startswith('<p class="lede">'):
        out.append(find("shape.lede", text(intro[0]) if intro else (secs[0][0] if secs else ""),
                        "the article must open with a lede paragraph and no heading"))
    if len(intro_ps) > 2:
        out.append(find("shape.intro-length", text(intro_ps[-1]), f"the introduction has {len(intro_ps)} paragraphs; at most 2"))
    pulls = re.findall(r'<aside class="pull">.*?</aside>', body, re.S)
    intro_pull = [b for b in intro if b.startswith('<aside class="pull">')]
    if not intro_pull:
        out.append(find("shape.pull", text(pulls[0]) if pulls else "", "no pull quote between the introduction and the body"))
    if len(pulls) > 1:
        out.append(find("shape.pull", text(pulls[1]), "more than one pull quote"))
    for i, b in enumerate(intro):
        if b.startswith('<aside class="pull">') and i + 1 < len(intro) and intro[i + 1] == "<hr />":
            out.append(find("shape.hr-after-pull", text(b), "an <hr /> after the pull quote: its own rules are the break"))
    kind = closer_kind(secs[-1][0]) if secs else None
    if not kind:
        out.append(find("shape.closer", secs[-1][0] if secs else "", "the last section is not a closer (Before you…, Try this tonight, TL;DR, Freebie)"))
    body_n = len(secs) - (2 if kind else 1)
    if not 3 <= body_n <= 4:
        out.append(find("shape.sections", " | ".join(s[0] for s in secs), f"{body_n} body sections; the shape wants 3 or 4, then a conclusion and a closer"))
    if kind and previous_closer and closer_kind(previous_closer) == kind:
        out.append(find("shape.closer-repeat", secs[-1][0], f"the previous article's closer was also this kind ({previous_closer})"))
    if kind:
        cb = "\n".join(secs[-1][1])
        items = [text(x) for x in re.findall(r"<li>(.*?)</li>", cb, re.S)]
        if kind == "tldr" and len(items) != 3:
            out.append(find("shape.closer-content", secs[-1][0], f"a TL;DR holds 3 findings, this one {len(items)}"))
        if kind == "before":
            if len(items) > 5:
                out.append(find("shape.closer-content", secs[-1][0], f"{len(items)} checks; at most 5"))
            for it in items:
                if is_order(it):
                    out.append(find("voice.order", it, "a check written as an order; write the state to confirm"))
        if kind == "tonight":
            ss = sentences(text(cb))
            if len(ss) > 3 or sum(map(is_order, ss)) > 1:
                out.append(find("shape.closer-content", secs[-1][0], "Try this tonight holds one action in at most three sentences"))
        if kind == "freebie":
            ex = excerpt_text(cb)
            if not ex:
                out.append(find("shape.closer-content", secs[-1][0], "a Freebie without its prompt in a <blockquote class=\"excerpt\">"))
            elif prompts_text is not None and re.sub(r"\s+", " ", ex) not in re.sub(r"\s+", " ", prompts_text):
                out.append(find("shape.freebie-prompt", ex, "the prompt is not word for word from the image-prompts file"))
    words = len(text(body).split())
    if not WORDS_MIN <= words <= WORDS_MAX:
        out.append(find("shape.length", "", f"{words} words; the shape wants {WORDS_MIN} to {WORDS_MAX}"))
    if "<table" in body:
        out.append(find("shape.table", text(re.search(r"<table.*?</table>", body, re.S).group(0))[:200], "a table of figures: the blog has none"))
    paras = [text(b) for b in blocks(body) if is_p(b)]
    total = sum(len(figures(p)) for p in paras)
    pw = sum(len(p.split()) for p in paras) or 1
    if 100 * total / pw > FIGURES_PER_100_WORDS:
        out.append(find("shape.figures", "", f"{100 * total / pw:.1f} figures per 100 words; at most {FIGURES_PER_100_WORDS}"))
    for p in paras:
        n = len(figures(p))
        if n > FIGURES_PER_PARAGRAPH:
            out.append(find("shape.figures", p, f"{n} figures in one paragraph; at most {FIGURES_PER_PARAGRAPH}"))
    # captions: the cover's is a line of the introduction, each picture's a line of its section
    if fm.get("thumbnailCaption") and fm["thumbnailCaption"] not in " ".join(text(b) for b in intro_ps):
        out.append(find("shape.caption", fm["thumbnailCaption"], "the cover's caption is not a line of the introduction"))
    for h, bl in secs:
        own = " ".join(text(b) for b in bl if is_p(b))
        for c in re.findall(r"<figcaption>(.*?)</figcaption>", "\n".join(bl), re.S):
            if text(c) not in own:
                out.append(find("shape.caption", text(c), f"the caption is not a line of its section ({h})"))
    return out

def check_voice(body):
    out = []
    intro, secs = sections(blocks(body))
    secs = [s for s in secs if s[0] != "Sources"]
    closer = secs[-1] if secs and closer_kind(secs[-1][0]) else None
    scope = intro + [b for s in secs if s is not closer for b in s[1]]
    for b in scope:
        if is_p(b) or b.startswith('<aside class="pull">'):
            for s in sentences(text(b)):
                if is_order(s):
                    out.append(find("voice.order", s, "an order to the reader; write the finding instead"))
    for c in re.findall(r"<figcaption>(.*?)</figcaption>", body, re.S):
        if is_order(text(c)):
            out.append(find("voice.order", text(c), "a caption that gives an order"))
    all_text = text(re.sub(r'<blockquote class="excerpt">.*?</blockquote>', "", body, flags=re.S))
    for m in LABEL.finditer(all_text):
        out.append(find("voice.label", sentence_at(all_text, m.start()), f"an advice label ({m.group(0)!r})"))
    fp = FIRST_PERSON.findall(all_text)
    if len(fp) > 2:
        out.append(find("voice.first-person", "", f"{len(fp)} first-person words ({', '.join(fp)}); at most 2"))
    return out

def sentence_list(body):
    out = []
    for b in blocks(body):
        if b.startswith("<table"):
            out += [text(r) for r in re.findall(r"<tr>(.*?)</tr>", b, re.S)]
        else:
            out += sentences(text(b))
    return out

def paragraph_list(body):
    """The original's paragraphs, the unit a claim lives in: one claim is often spread over two sentences. A table
    belongs to the paragraph before it, which introduces it."""
    out = []
    for b in blocks(body):
        if b.startswith("<table") and out:
            out[-1] += " " + " ".join(text(r) for r in re.findall(r"<tr>(.*?)</tr>", b, re.S))
        elif is_p(b) or b.startswith(("<ul", "<ol", "<aside", "<blockquote")):
            out.append(text(b))
    return out

def has(t, tok):
    """tok stands in t as a whole token: $2.99 is not inside $12.99, 10% is not inside 100%."""
    return re.search(r"(?<![\w$£€.,])" + re.escape(tok) + r"(?![\w%]|[.,]\d)", t) is not None

def check_facts(body, original_body):
    out = []
    draft = sentence_list(re.sub(r'<blockquote class="excerpt">.*?</blockquote>', "", body, flags=re.S))
    orig = sentence_list(original_body)
    oparas = paragraph_list(original_body)
    orig_text = " ".join(orig)
    onums = {n for s in orig for n in figures(s) + re.findall(r"\b(?:19|20)\d\d\b", s)}
    nums_of = lambda s: set(figures(s) + re.findall(r"\b(?:19|20)\d\d\b", s))
    ocaps = set(CAP.findall(orig_text)); owords = set(re.findall(r"[A-Za-z+&.]+", orig_text))
    seen = set()
    for s in draft:
        for n in sorted(nums_of(s) - onums):
            out.append(find("facts.new-number", s, f"{n} is not in the original: show its arithmetic, or it is a new fact"))
        for c in CAP.findall(s):
            if c not in ocaps and not all(w in owords for w in c.split()) and (c, s) not in seen:
                seen.add((c, s)); out.append(find("facts.new-name", s, f"{c!r} is not in the original"))
        if not HEDGE.search(s):
            for n in nums_of(s) & onums:
                withn = [o for o in orig if n in nums_of(o)]
                if withn and all(HEDGE.search(o) for o in withn):
                    out.append(find("facts.qualifier-dropped", s, f"the original never states {n} without a qualifier"))
        toks = (nums_of(s) & onums) | {c for c in CAP.findall(s) if c in ocaps}
        for a, b in itertools.combinations(sorted(toks), 2):
            if not any(has(o, a) and has(o, b) for o in oparas):
                out.append(find("facts.pair", s, f"{a} and {b} never stand together in one paragraph of the original: check the claim"))
    for i, s in enumerate(draft):
        near = " ".join(draft[max(0, i - 1): i + 1])
        if CAUSE.search(s) and SURVEY.search(near) and not re.search(r"\b(?:not|cannot|can't|doesn't|never)\b", s):
            out.append(find("facts.causation", s, "a survey shows what goes together, not what causes what"))
        for m in ABSOLUTE.finditer(s):
            if not re.search(rf"\b{re.escape(m.group(0))}\b", orig_text, re.I):
                out.append(find("facts.certainty", s, f"{m.group(0)!r} is new certainty the original does not claim"))
    return out

KNOWN = {"ebook", "ebooks", "kobo", "kenp", "ingramspark", "smashwords", "overdrive", "hoopla", "backlist", "backlists",
         "kindle", "kdp", "draft2digital", "tolino", "gardners", "vivlio", "everand", "epub", "epubcheck", "beuk"}

def check_languagetool(rt):
    url = os.environ.get("LANGUAGETOOL_URL", "http://localhost:8081").rstrip("/") + "/v2/check"
    data = urllib.parse.urlencode({"language": "en-GB", "text": rt, "level": "picky"}).encode()
    try:
        ms = json.load(urllib.request.urlopen(url, data=data, timeout=120))["matches"]
    except Exception as e:
        return [find("skipped.languagetool", "", f"LanguageTool not reachable at {url}: {e}")]
    out = []
    for m in ms:
        c = m["context"]; span = c["text"][c["offset"]:c["offset"] + c["length"]]
        cat = m["rule"]["category"]["name"]
        if cat == "Possible Typo" and any(w.strip(".,").lower() in KNOWN for w in span.split()):
            continue
        if "Oxford spelling" in cat:
            continue
        rep = ", ".join(x["value"] for x in m["replacements"][:2])
        out.append(find("prose.languagetool", sentence_at(rt, m["offset"]), f"[{cat}] {span!r} -> {rep!r}: {m['message']}"))
    return out

def check_write_good(rt):
    bin_ = os.environ.get("WRITE_GOOD")
    if not bin_ or not Path(bin_).exists():
        return [find("skipped.write-good", "", "WRITE_GOOD is not set to the write-good bin")]
    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / "draft.txt"; f.write_text(rt, encoding="utf-8")
        r = subprocess.run([bin_, str(f)], capture_output=True, text=True, encoding="utf-8", shell=os.name == "nt")
    lines = rt.split("\n"); out = []
    for m in re.finditer(r'^"(.*?)" (.*?) on line (\d+) at column (\d+)', r.stdout, re.M):
        snippet, msg, ln, col = m.group(1), m.group(2), int(m.group(3)), int(m.group(4))
        line = lines[ln - 1] if 0 < ln <= len(lines) else ""
        out.append(find("prose.write-good", sentence_at(line, col) if line else snippet, f"{snippet!r} {msg}"))
    return out

def check_openers(rt):
    out = []
    ss = [s for b in rt.split("\n\n") for s in sentences(b)]
    so = [s for s in ss if re.match(r"So\b", s)]
    if len(so) > 2:
        out += [find("prose.so-opener", s, f"{len(so)} sentences open with 'So'; at most 2") for s in so]
    for s in ss:
        if re.match(r"(?:It is|It's|There is|There are|There was|There were|All of)\b", s):
            out.append(find("prose.weak-opener", s, "a weak opener (It is / There is / All of)"))
    return out

def run_hemingway(texts):
    """{name: reading text} -> {name: Hemingway's result} through the free web editor, or None if it cannot run."""
    if not os.environ.get("PLAYWRIGHT_CORE"):
        return None
    with tempfile.TemporaryDirectory() as d:
        for name, t in texts.items():
            (Path(d) / f"{name}.txt").write_text(t, encoding="utf-8")
        out = Path(d) / "hem.json"
        subprocess.run(["node", str(HERE / "hemingway.mjs"), d, str(out)], check=False, capture_output=True)
        return json.loads(out.read_text(encoding="utf-8")) if out.exists() else None

def check_hemingway(r):
    if r is None:
        return [find("skipped.hemingway", "", "Hemingway did not run (PLAYWRIGHT_CORE unset, or the site did not answer)")]
    out = []
    g = r.get("grade") or ""
    if g == "Post-graduate" or (re.match(r"Grade (\d+)", g) and int(g.split()[1]) > 8):
        out.append(find("prose.hemingway-grade", "", f"Hemingway {g}; at most Grade 8"))
    for s in r.get("veryHardSentences") or []:
        out.append(find("prose.hemingway-very-hard", s, "a very hard sentence"))
    hard = r.get("hard") or [0, 1]
    if hard[1] and hard[0] / hard[1] > 0.10:
        out.append(find("prose.hemingway-hard-share", "", f"{hard[0]} of {hard[1]} sentences hard; under 10%"))
    for s in r.get("hardSentences") or []:
        out.append(find("prose.hemingway-hard", s, "a hard sentence"))
    for w in r.get("weakenerPhrases") or []:
        out.append(find("prose.hemingway-weakener", w, "a weakener (passive voice or adverb)"))
    return out

# ---------------------------------------------------------------- running it

def check(path, original_body, prompts_text, previous_closer, hem=None):
    fm, body = load(path)
    rt = reading_text(body)
    out = check_shape(fm, body, prompts_text, previous_closer) + check_voice(body)
    out += check_facts(body, original_body) if original_body is not None else [find("skipped.facts", "", "no --original given")]
    out += check_openers(rt) + check_languagetool(rt) + check_write_good(rt)
    if hem is not False:
        out += check_hemingway(hem)
    return out

def main():
    a = argparse.ArgumentParser()
    a.add_argument("drafts", nargs="+")
    a.add_argument("--original"); a.add_argument("--prompts"); a.add_argument("--previous-closer")
    a.add_argument("--hemingway", action="store_true"); a.add_argument("--json")
    o = a.parse_args()
    original_body = load(o.original)[1] if o.original else None
    prompts_text = Path(o.prompts).read_text(encoding="utf-8") if o.prompts else None
    names = {d: Path(d).name.replace(".post.html", "").replace(".html", "") for d in o.drafts}
    hems = run_hemingway({names[d]: reading_text(load(d)[1]) for d in o.drafts}) if o.hemingway else None
    results = {}
    for d in o.drafts:
        hem = (hems or {}).get(names[d]) if o.hemingway else False
        results[names[d]] = check(d, original_body, prompts_text, o.previous_closer, hem)
        fs = [f for f in results[names[d]] if not f["check"].startswith("skipped.")]
        skipped = [f["check"][8:] for f in results[names[d]] if f["check"].startswith("skipped.")]
        print(f"{names[d]}: {len(fs)} findings" + (f" (skipped: {', '.join(skipped)})" if skipped else ""))
        if len(o.drafts) == 1:
            for f in results[names[d]]:
                print(f"  [{f['check']}] {f['message']}" + (f"\n      {f['where'][:160]}" if f["where"] else ""))
    if o.json:
        Path(o.json).write_text(json.dumps(results, indent=1, ensure_ascii=False), encoding="utf-8")

if __name__ == "__main__":
    main()
