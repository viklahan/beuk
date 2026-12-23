"""The Beuk editor (v5): checks a blog article (a stored post.html) against the Beuk editor prompt.

    python -I -X utf8 tools/blog/editor/beuk_editor.py <draft post.html>... --original <post.html>
        [--prompts <image-prompts.md>] [--previous-closer "<heading>"] [--hemingway] [--sources [<folder>]]
        [--json <out.json>]

What it checks:
- shape: lede introduction, pull quote, 3-4 body sections, conclusion, rotating closer, length, figures; v7's pull
  quotes (none in the conclusion, one per section at most, never repeated, one Beuk line at most) and no links in the
  article text
- voice: orders to the reader, advice labels, first-person phrases
- facts, against the original: new numbers and names, dropped qualifiers, figures and names that never stand
  together in the original, survey results read as cause, new certainty
- prose: weak openers, "So" openers, LanguageTool (en-GB), write-good, Hemingway Editor
- slop (v4): the signs of machine-written prose named by humanizer, stop-slop, claude-blog and AI-Research-SKILLs
  (credits in NOTICE): staged contrasts, run-ups, inflated significance, AI words, dashes, rows of fragments
- sources (v4, with --sources): each quotation and cited figure is looked for on the page the article cites
  (2026-12-07: through soft hyphens and ligatures, dotted numbers whole, two-source citations, £93.00 and 145%,
  a 150-word floor for kept copies too, a quotation over several sentences, ‘free’ for the page's “free”; tests in
  test_beuk_editor.py)
- v5: a word swapped inside a closed set (a month, a period, a region, a format), the sources list against the
  original's (titles, links, notes), orders in the third person, the rule between sections, then/than, wordy
  phrases, double negatives, scene-setting openers and gloss tails

Each finding is {"check", "where", "message"}: something for a person to read. The facts checks flag what a
person must confirm against the sources; a flag there is not a verdict, and no flag there is not proof.

The tools are env seams: LANGUAGETOOL_URL (default http://localhost:8081), WRITE_GOOD (the write-good bin),
PLAYWRIGHT_CORE (for --hemingway, and for --sources to read a page a plain fetch cannot), BEUK_SOURCES_CACHE (the
folder --sources keeps pages in when none is given; default ~/.cache/beuk-editor-sources). A tool that is not there
is reported as skipped, and a page that cannot be read as unread, never as a pass.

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

INLINE = re.compile(r"</?(?:a|em|strong|i|b|span|abbr|code|small|mark|q|sub)\b[^>]*>", re.I)

def text(h):
    """Visible text. Inline tags go without a space, so <em>Ashes</em>. reads Ashes. and not Ashes . as v3 had it."""
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", INLINE.sub("", h)))).strip()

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
# Not the 2 in Draft2Digital, nor the 2 of 20p or 20th; WCAG 1.4.8 and version 5.4.0 are one figure each.
NUM = re.compile(r"(?<![A-Za-z\d.,])[$£€]?\d[\d,]*(?:\.\d+)*%?(?![A-Za-z\d]|[.,]\d)")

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
                   r"\bI would (?:also )?(?:advise|suggest|recommend)\b|\bhere is what I would\b|\bmy (?:tip|suggestion|recommendation)\b|"
                   # v3 (round 3: "My take:", "To my mind", "Personally, I count"): the family, not the one phrase
                   r"\bmy (?:take|view|verdict|two cents|bet|feeling|sense|guess)\b|\bpersonally\b|\bto my mind\b|\bif you ask me\b|"
                   r"\bfor my money\b|\bin my book\b|\bas I see it\b|\bI (?:think|believe|feel|reckon|find|count)\b", re.I)
# v3: "My" opening a sentence is first person too (round 3's "My take:" passed a lower-case-only match)
FIRST_PERSON = re.compile(r"\b(?:I|I'm|I've|I'd|[Mm]y|[Mm]e|[Mm]ine|[Mm]yself)\b")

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
    # v7 (V, 2026-12-07): one pull quote after the introduction and one in each body section, never repeated; the
    # conclusion takes none; at most one Beuk line (a pull quote with no one named under it), after the introduction.
    # Any number is allowed in the desk (V, 2026-12-12), so a section without one is not flagged.
    if len(intro_pull) > 1:
        out.append(find("shape.pull", text(intro_pull[1]), "more than one pull quote after the introduction"))
    kind_ = closer_kind(secs[-1][0]) if secs else None
    flagged = set()
    conclusion = secs[-2][0] if kind_ and len(secs) >= 2 else None
    for h, bl in secs[:-1] if kind_ else secs:
        sp = [b for b in bl if b.startswith('<aside class="pull">')]
        if h == conclusion and sp:
            flagged.add(sp[0])
            out.append(find("shape.pull", text(sp[0]), f"a pull quote in the conclusion ({h}): the conclusion takes none"))
        elif len(sp) > 1:
            out.append(find("shape.pull", text(sp[1]), f"more than one pull quote in “{h}”: one per section"))
    said = lambda q: re.sub(r"<(cite|p class=\"by\")\b.*?</(cite|p)>", "", q, flags=re.S)
    seen = set()
    for q in pulls:
        key = text(re.sub(r"<sup\b.*?</sup>", "", said(q))).lower()
        if key and key in seen:
            out.append(find("shape.pull", text(said(q)), "the same pull quote twice: never repeated"))
        seen.add(key)
    ours = [q for q in pulls if "<cite" not in q and '<p class="by"' not in q]
    if len(ours) > 1:
        flagged.add(ours[1])
        out.append(find("shape.beuk-line", text(ours[1]), f"{len(ours)} Beuk lines (pull quotes that name no one); at most one"))
    for b in [b for h, bl in secs for b in bl if b in ours and b not in flagged]:
        out.append(find("shape.beuk-line", text(b), "a Beuk line inside a section: the article's one Beuk line goes after the introduction"))
    # v7 layout: no links in the article text; sources only at the end (a link to the blog's own pages is no source)
    head = body.split('<section class="sources">')[0]
    for m in re.finditer(r'<a href="([^"#/][^"]*)"[^>]*>(.*?)</a>', head, re.S):
        out.append(find("layout.link", sentence_at(text(head), len(text(head[:m.start()]))),
                        f"links to {m.group(1)} in the article text: sources go only in the list at the end"))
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
        # V, 2026-12-06: the closer "needs to be a list or something catchy which the user would remember"
        if not items:
            out.append(find("shape.closer-list", secs[-1][0], "the closer holds no list; it ends on a list of 3 to 5 items, each led by a bold hook"))
        if kind in ("tonight", "freebie"):
            raw = re.findall(r"<li>(.*?)</li>", cb, re.S)
            if raw and len(raw) != 3:
                out.append(find("shape.closer-content", secs[-1][0], f"{len(raw)} steps; Try this tonight and the Freebie hold three"))
            for r_ in raw:
                if not re.match(r"\s*<(?:strong|b)>", r_):
                    out.append(find("shape.closer-content", text(r_), "a step that does not open on its bold hook"))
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

# ---------------------------------------------------------------- v1: what round 1 taught (2026-12-06)
# v0 caught 18 of 30 planted mistakes blind; facts 2 of 9. A claim moved within a paragraph (KDP's 60 days
# became Kobo's 45; KDP's $3.39 became Apple's $3.49; Written Word Media's estimate became Amazon's), and a
# dropped limit ("original ebooks", "from books") passed every paragraph-level check. v1 aligns each sentence
# with the original sentences it comes from and checks the claim there.

STOP = set("""the a an and or of to in on for at by with from as is are was were be been it its this that these those
which who whom what when where while than then so but not no if into onto over under each every any all some most
more less your you their they them his her our we one two its it's has have had can will would could should may
might do does did about also only just""".split())

def stem(w):
    w = re.sub(r"'s$", "", w)
    return w[:-1] if len(w) > 4 and w.endswith("s") and not w.endswith("ss") else w

def content(s):
    return {stem(w) for w in re.findall(r"[a-z][a-z0-9+&'-]{2,}", s.lower()) if w not in STOP}

NAME = re.compile(r"\b[A-Z][\w+&]*(?:\.com)?(?:(?: &)? [A-Z][\w+&]*)*")

def names_in(s):
    """Every capitalised name, sentence-initial ones too, without a possessive 's or a leading "The", "In"…"""
    out = set()
    for n in NAME.findall(s):
        n = re.sub(r"'s$", "", n)
        while True:
            m = re.match(r"(?:The|In|On|At|By|For|From|A|An|And|But|So|Its|This|That|If|When|While|Once|Above|Every|Each|One|Two) (.+)$", n)
            if not m:
                break
            n = m.group(1)
        if n not in {"The", "In", "On", "At", "By", "For", "From", "A", "An", "And", "But", "So", "It", "Its", "This", "That"}:
            out.add(n)
    return out

def nums(s):
    return set(figures(s)) | set(re.findall(r"\b(?:19|20)\d\d\b", s))

# one source (<sup><a href="#s10">10</a></sup>) or several (<sup><a href="#s21">21</a>,<a href="#s22">22</a></sup>)
SUP = re.compile(r'<sup>((?:\s*,?\s*<a href="#s\d+">\[?\d+\]?</a>)+)\s*</sup>')

def cite_text(h):
    """Text with each citation kept as a marker on its sentence: price.<sup>10</sup> -> price⟦s10⟧, and a sentence
    cited to two sources carries both markers."""
    h = SUP.sub(lambda m: "".join(f"⟦{i}⟧" for i in re.findall(r'href="#(s\d+)"', m.group(1))), h)
    t = text(h)
    return re.sub(r"([.!?,;:])((?:⟦s\d+⟧)+)", r"\2\1", t)

def claims(body_with_sups):
    """[(sentence, {cited source ids})], table rows as claims of their own."""
    out = []
    for b in blocks(body_with_sups):
        if b.startswith("<table"):
            out += [(text(r), set()) for r in re.findall(r"<tr>(.*?)</tr>", b, re.S)]
            continue
        if b.startswith('<blockquote class="excerpt">') or b.startswith(("<figure", "<pre")) or b.startswith("<h2"):
            continue
        for s in sentences(cite_text(b)):
            out.append((re.sub(r"⟦s\d+⟧", "", s), set(re.findall(r"⟦(s\d+)⟧", s))))
    return out

def quotations(body_with_sups):
    """[(the sentence or sentences that hold it, the quotation, {cited source ids})]. A quotation that runs over
    several sentences ("…about design. They don't understand…") is one quotation, cited by any of its sentences
    (2026-12-07: read one sentence at a time, no sentence held both its marks, so it was never checked)."""
    out = []
    for b in blocks(body_with_sups):
        if b.startswith("<table"):
            units = [text(r) for r in re.findall(r"<tr>(.*?)</tr>", b, re.S)]
        elif b.startswith('<blockquote class="excerpt">') or b.startswith(("<figure", "<pre")) or b.startswith("<h2"):
            continue
        else:
            units = sentences(cite_text(b))
        i = 0
        while i < len(units):
            j = i
            while j + 1 < len(units) and " ".join(units[i:j + 1]).count("“") > " ".join(units[i:j + 1]).count("”"):
                j += 1   # a quotation still open: it goes on into the next sentence
            s = " ".join(units[i:j + 1])
            ids, s = set(re.findall(r"⟦(s\d+)⟧", s)), re.sub(r"⟦s\d+⟧", "", s)
            out += [(s, q, ids) for q in re.findall(r"“([^”]+)”", s)]
            i = j + 1
    return out

CONTINUES = re.compile(r"^(?:But |And |So |Then )?(?:first |also |then )?(?:It|Its|it|its|They|Their|they|their|This|That|These|Those|this|that)\b")

def statements(body):
    """The original's statements: a sentence, joined to the one before when it carries on its subject ("Draft2Digital
    is one. It keeps approximately 10%"). A table row is a statement of its own."""
    out = []
    body = re.sub(r"<sup\b.*?</sup>", "", body, flags=re.S)   # "in 2022.<sup>18</sup> Across" is two sentences
    for b in blocks(body):
        if b.startswith("<table"):
            out += [text(r) for r in re.findall(r"<tr>(.*?)</tr>", b, re.S)]
            continue
        if b.startswith(("<figure", "<pre")) or b.startswith("<h2"):
            continue
        first = True
        for s in sentences(text(b)):
            if out and not first and CONTINUES.match(s):
                out[-1] += " " + s
            else:
                out.append(s)
            first = False
    return out

def source_urls(raw):
    sec = raw.split('<section class="sources">', 1)[-1]
    return {i: u for i, u in re.findall(r'<li id="(s\d+)">.*?href="([^"]+)"', sec, re.S)}

def align(tokens, orig, k):
    """The k original sentences most like this one, by shared words weighted by rarity: "retail" or a figure says
    more about which claim a sentence holds than "Apple", which stands in half the article."""
    toks = [content(o) | nums(o) for o, _ in orig]
    df = {}
    for ts in toks:
        for t in ts:
            df[t] = df.get(t, 0) + 1
    idf = lambda t: 1.0 / df.get(t, 1)
    scored = sorted(((sum(idf(t) for t in tokens & ts), -i) for i, ts in enumerate(toks)), reverse=True)
    out, kept = [], []
    for sc, i in scored:
        if sc <= 0 or len(out) == k:
            break
        if any(toks[-i] <= t for t in kept):   # a repeat (a closing list restating a line) counts once
            continue
        out.append(orig[-i]); kept.append(toks[-i])
    return out

ATTRIBUTION = re.compile(r"\b(?:[Bb]y|[Aa]ccording to|[Ii]n|[Ff]rom) (?:the )?([A-Z][\w+&]*(?: [A-Z&][\w+&]*)*)'s (?:own )?(?:count|tracker|estimate|example|survey|report|figures|data|terms|table)\b|"
                         r"\baccording to ([A-Z][\w+&]*(?: [A-Z&][\w+&]*)*)\b|"
                         r"\b([A-Z][\w+&]*(?: [A-Z&][\w+&]*)*) (?:reports?|reported|estimates?|estimated|puts|says|said|found|recommends)\b")

def orgs_in(o):
    return set(CAP.findall(o))

QUALIFIERS = [("about", r"\b(?:about|approximately|around|roughly|nearly|almost|close to|a little over|just over)\s+(?=[$£€]?\d|half|a (?:third|quarter))"),
              ("original", r"\boriginal\b"), ("from books", r"\bfrom books\b"), ("in total", r"\b(?:in )?total\b"),
              ("median", r"\bmedian\b"), ("average", r"\baverage\b"), ("estimate", r"\bestimate[sd]?\b|\btracker\b|\bcount\b"),
              ("minimum", r"\bminimum\b"), ("maximum", r"\bmaximum\b"), ("net", r"\bnet\b"), ("gross", r"\bgross\b"),
              ("wholesale", r"\bwholesale\b"), ("full-time", r"\bfull-time\b"), ("self-published", r"\bself-published\b"),
              # a range said another way is still a range: "up to $12.99" and "$2.99 or more" = "between $2.99 and $12.99"
              ("a range", r"\bat least\b|\bup to\b|\bor more\b|\band above\b|\bor below\b|\bor less\b|\bfrom\b.*\bup\b|\bbetween\b")]
RANGE_SAID = r"\bat least\b|\bup to\b|\bor more\b|\band above\b|\bor below\b|\bor less\b|\bbetween\b|\bfrom\b|\bup\b|\bbelow\b|\babove\b|\bunder\b|\boutside\b"
QUANT = re.compile(r"\b(?:a|one|two|three|four) (?:third|quarter|fifth|tenth)s?\b|\b(?:half|twice|double|triple)\b|"
                   r"\bthe (?:majority|minority)\b|\b(?:one|two|three|four|five|six|seven|eight|nine|ten) (?:in|out of) "
                   r"(?:\w+)\b|\b(?:a|one) (?:hundred|thousand|million|billion)\b", re.I)

def check_claims(raw_draft, raw_orig):
    out = []
    dbody = raw_draft.split("\n---\n", 1)[-1].split('<section class="sources">')[0]
    obody = raw_orig.split("\n---\n", 1)[-1].split('<section class="sources">')[0]
    dclaims, oclaims = claims(dbody), claims(obody)
    dsrc, osrc = source_urls(raw_draft), source_urls(raw_orig)
    dsrc_text = source_texts(raw_draft)
    otext = " ".join(o for o, _ in oclaims)
    onums = set().union(*(nums(o) for o, _ in oclaims)) if oclaims else set()
    ocaps = set(CAP.findall(otext))
    # the stores, bodies and products the original names (a name that also stands mid-sentence somewhere)
    onames = {n for n in names_in(otext) if n in ocaps}
    osrc_text = source_texts(raw_orig)
    bearers_o = {n for n in onames if len(key(n)) > 2 and any(key(n) in key(t) for t in osrc_text.values())}
    # v3: names the original only ever puts first in a sentence ("Written Word Media's tracker puts…") are names too:
    # a run of several capitalised words, or one that is a source's publisher
    known = ocaps | {n for n in names_in(otext) if " " in n or (len(key(n)) > 2 and any(key(n) in key(t) for t in osrc_text.values()))}
    ochains = statements(obody)
    intro, secs = sections(blocks(dbody))
    closer_text = text("\n".join(secs[-1][1])) if secs and closer_kind(secs[-1][0]) else ""
    for s, cites in dclaims:
        if closer_text and s in closer_text:
            continue
        base_tokens = content(s) | nums(s)
        # each figure and name in the sentence stands in the original sentences it comes from
        # a store's figure is that store's: KDP's 60 days is not Kobo's 45, KDP's $3.39 is not Apple's $3.49
        orgs = names_in(s) & bearers_o
        for n in sorted(nums(s) & onums):
            if re.fullmatch(r"\d", n):
                continue
            for org in sorted(orgs):
                if not any(has(c, n) and has(c, org) for c in ochains):
                    out.append(find("facts.org-figure", s, f"{n} never stands with {org} in one statement of the original: whose figure is it?"))
        for t in sorted(nums(s) & onums):
            near = align(base_tokens - {t}, oclaims, 5)
            if near and not any(t in nums(o) for o, _ in near):
                out.append(find("facts.claim", s, f"{t} is not in the original sentences this one comes from: check it belongs to this claim"))
        # who says it: an attributed claim ("By X's count", "X's own example", "X reports") is X's in the original:
        # X stands in the original sentence that holds the claim, or, where that sentence names no one, in the
        # nearest sentence before it that does ("Its own example" after "IngramSpark charges").
        for m in ATTRIBUTION.finditer(s):
            x = next(g for g in m.groups() if g)
            if x not in known and not any(x in c for c in known):
                continue
            # v3: the two original sentences closest to this one (one alone mislaid "By Written Word Media's count"
            # on its neighbour); for each, whose claim it is: the source the original cites for it (round 3 credited
            # the Authors Guild's medians to Written Word Media), or else the nearest sentence before it that names
            # someone. The claim is x's if either says so.
            near = align(base_tokens - content(x), oclaims, 2)
            if not near:
                continue
            # …or the original has a statement of x's own that shares three of this claim's words ("Written Word
            # Media's tracker puts October 2026 at $0.005566 a page" for "By Written Word Media's count, a page
            # earned … in October 2026")
            # (one sentence, not a joined statement: "…one return undoes more than two and a half sales. That is why
            # the split makes sense: KDP…" does not make IngramSpark's example KDP's)
            if any(has(c, x) and len((content(c) | nums(c)) & (base_tokens - content(x))) >= 3 for c, _ in oclaims):
                continue
            owners = []
            for o, _ in near:
                i = next(j for j, (oo, _) in enumerate(oclaims) if oo == o)
                cited = oclaims[i][1]
                if cited:
                    pubs = " ".join(osrc_text.get(c, "") for c in sorted(cited))
                    owners.append((key(x) in key(pubs) or has(o, x), f"the original cites it to {pubs.split(' · ')[0].strip()[:80]}"))
                    continue
                named = next((oclaims[j][0] for j in range(i, -1, -1) if names_in(oclaims[j][0]) & onames), None)
                if named:
                    owners.append((has(named, x) or x in named, f"the original's nearest named sentence: “{named[:90]}”"))
            if owners and not any(ok for ok, _ in owners):
                out.append(find("facts.attribution", s, f"this claim is not {x}'s in the original: {owners[0][1]}"))
        # the limits the original puts on a figure survive: for each figure, the original sentence that holds it
        # and is most like this one, and the clause in it that carries the figure ("a median of $12,800 from books")
        for n in sorted(nums(s) & onums):
            holders = [(o, c) for o, c in oclaims if n in nums(o)]
            best = align(base_tokens, holders, 1)
            if not best:
                continue
            for clause in re.split(r"[,;:](?=\s)| and | but ", best[0][0]):   # not the comma in $12,800
                if n not in nums(clause):
                    continue
                for name, rx in QUALIFIERS:
                    said = RANGE_SAID if name == "a range" else rx
                    if re.search(rx, clause, re.I) and not re.search(said, s, re.I):
                        out.append(find("facts.qualifier-dropped", s, f"the original says {name!r} of {n} here: the limit went missing"))
        # a year keeps its role: "income in 2022" and "the 2023 survey" are different years for a reason
        for m in re.finditer(r"([A-Za-z’']+)\s+((?:19|20)\d\d)\b", s):
            w, y = stem(m.group(1).lower().replace("’", "'")), m.group(2)
            if y in onums and not any(stem(p.lower().replace("’", "'")) == w for p in re.findall(r"([A-Za-z’']+)\s+" + y + r"\b", otext)):
                out.append(find("facts.date", s, f"“{m.group(0)}”: the original never puts {y} after “{m.group(1)}”; check which year this is"))
        # figures in words are figures too
        for m in QUANT.finditer(s):
            if m.group(0).lower() not in otext.lower():
                out.append(find("facts.new-number", s, f"{m.group(0)!r} is a figure the original does not hold"))
        # a sentence that names a store or a body with its own source cites that source (an Apple claim cites
        # Apple, not Kobo's help pages)
        if cites and dsrc:
            bearers = {c for c in names_in(s) if c in onames and len(key(c)) > 2 and any(key(c) in key(src) for src in dsrc_text.values())}
            if len(bearers) == 1 and not any(key(b) in key(dsrc_text.get(c, "")) for b in bearers for c in cites):
                out.append(find("facts.citation", s, f"names {', '.join(sorted(bearers))} but cites {', '.join(dsrc.get(c, c) for c in sorted(cites))}"))
    return out

def key(t):
    return re.sub(r"[^a-z0-9]", "", t.lower().replace(".com", ""))

def source_texts(raw):
    """Who each source is: its publisher line and its web address (not its note, which names months and taxes)."""
    sec = raw.split('<section class="sources">', 1)[-1]
    out = {}
    for i, li in re.findall(r'<li id="(s\d+)">(.*?)</li>', sec, re.S):
        pub = " ".join(re.findall(r'<span class="src-pub">(.*?)</span>', li, re.S))
        out[i] = html.unescape(re.sub(r"<[^>]+>", " ", pub)) + " " + " ".join(re.findall(r'href="https?://([^/"]+)', li))
    return out

def check_fixed(fm, raw_draft, raw_orig):
    """What the rewrite keeps: title, standfirst, the cover's alt text and caption, each picture's alt text."""
    out = []
    ofm = dict(re.findall(r"^(\w+): (.*)$", raw_orig[4:].split("\n---\n", 1)[0], re.M))
    for k in ("title", "standfirst", "thumbnailAlt", "thumbnailCaption", "category", "date"):
        if k in ofm and fm.get(k) != ofm[k]:
            out.append(find("shape.fixed", fm.get(k, ""), f"{k} changed; it stays as the original has it"))
    oalt = dict(re.findall(r'<img src="([^"]+)"[^>]*alt="([^"]*)"', raw_orig))
    for src, alt in re.findall(r'<img src="([^"]+)"[^>]*alt="([^"]*)"', raw_draft):
        if src in oalt and alt != oalt[src]:
            out.append(find("shape.fixed", html.unescape(alt), f"the alt text of {src} changed; it stays as the original has it"))
    words = len(text(load_body(raw_draft)).split())
    if fm.get("readMinutes", "").isdigit() and abs(int(fm["readMinutes"]) - -(-words // 190)) > 1:
        out.append(find("shape.read-minutes", "", f"readMinutes {fm['readMinutes']} for {words} words; about {-(-words // 190)} at 190 a minute"))
    return out

def load_body(raw):
    return re.sub(r"<sup\b.*?</sup>", "", raw.split("\n---\n", 1)[-1].split('<section class="sources">')[0], flags=re.S)

AGREE = re.compile(r"\b(?:two|three|four|five|six|seven|eight|nine|ten|both|several|many|few|these|those)\s+(?:\w+ )?(\w+s)\s+(\w+?)(?:es|s)\b", re.I)

def check_grammar(rt):
    """Two slips LanguageTool 6.6 misses without its n-gram data (round 1): a plural subject with a singular verb
    ("two choices fixes"), and "there" for "their" before a plural noun ("there authors share")."""
    out = []
    for s in (s for b in rt.split("\n\n") for s in sentences(b)):
        for m in AGREE.finditer(s):
            if m.group(2).lower() in VERBS or (m.group(2) + "e").lower() in VERBS:
                out.append(find("prose.grammar", s, f"{m.group(0)!r}: a plural subject with a singular verb"))
        for m in re.finditer(r"\bthere (\w+s) (\w+)\b", s, re.I):
            if m.group(1).lower() not in {"is", "was", "has", "goes", "comes", "lies", "stands", "seems", "appears", "exists", "remains"} and m.group(2).lower() in VERBS:
                out.append(find("prose.grammar", s, f"{m.group(0)!r}: 'their' (belonging to them) or 'there' (a place)?"))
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

# ---------------------------------------------------------------- v2: what round 2 taught (2026-12-06)
# v1 caught 15 of 20 planted mistakes blind in round 2; facts 2 of 6. It missed new wording for old families:
# "keeps paying" became "never stops paying"; KDP's band top $12.99 became $9.99, the band's OLD top ("Amazon
# raised the top of the band from $9.99"); "For a book that Amazon counts at 300 pages, a full read…" lost its
# condition, which the original states in the same paragraph ("That makes a full read worth about half a sale.
# A reader who finished a 300-KENP book…"); a pull quote was credited to the Authors Guild, who never said it. Each check below is
# written for the family, not for that sentence. (Not checkable against the original: a hedge the rewrite added
# itself, "Part of that is true" → "That is true". The original never makes that promise.)

ABSOLUTE_MORE = re.compile(r"\bnever (?:stops?|stopped|ends?|ended|runs? out|dries? up|fails?|failed|slows?|drops?|falls?)\b|"
                           r"\bforever\b|\bfor ever\b|\bfor good\b|\bfor life\b|\bpermanent(?:ly)?\b|\bwill (?:always|never)\b|"
                           r"\bevery single \w+\b|\bevery time\b|\bevery reader\b|\bno matter\b|\bcan(?:not|'t) fail\b|"
                           r"\bnothing but\b|\bonly ever\b|\bat all times\b|\bwithout exception\b|\bin every case\b", re.I)
JUDGEMENT_HEDGE = re.compile(r"\b(?:part of|partly|in part|some|sometimes|often|usually|generally|typically|mostly|largely|"
                             r"may|might|can|could|tends? to|most|many|few|rarely|seldom|probably|likely|perhaps|not always|"
                             r"not every|a little|slightly|somewhat)\b", re.I)
FORMER = re.compile(r"\b(?:raised|lowered|cut|increased|reduced|dropped|changed|moved|rose|fell|went up|went down|lifted)\b"
                    r"[^.]*?\bfrom\s+([$£€]?\d[\d,]*(?:\.\d+)?%?)", re.I)
DEPENDS = re.compile(r"^(?:That|This|These|Those|Which|Such)\b")
WORKED_OUT = re.compile(r"\bworth\b|\bmakes?\b|\bcomes? to\b|\bworks? out\b|\bequals?\b|\bamounts? to\b", re.I)
SKIP_BLOCK = ("<table", "<figure", "<h2", '<blockquote class="excerpt">')

def overlap(s, o):
    a, b = content(s), content(o)
    return len(a & b), (len(a & b) / len(a) if a else 0.0)

def ordered_sentences(body):
    """[(sentence, paragraph number)] in order, citation marks out, tables, figures, headings and the freebie out."""
    body = re.sub(r"<sup\b.*?</sup>", "", body, flags=re.S)
    return [(s, i) for i, b in enumerate(blocks(body)) if not b.startswith(SKIP_BLOCK) for s in sentences(text(b))]

def check_claims_v2(raw_draft, raw_orig):
    out = []
    dbody = raw_draft.split("\n---\n", 1)[-1].split('<section class="sources">')[0]
    obody = raw_orig.split("\n---\n", 1)[-1].split('<section class="sources">')[0]
    oseq, dseq = ordered_sentences(obody), ordered_sentences(dbody)
    otext = " ".join(s for s, _ in oseq)
    with_sources = otext + " " + text(raw_orig.split('<section class="sources">', 1)[-1])
    intro, secs = sections(blocks(dbody))
    closer_text = text("\n".join(secs[-1][1])) if secs and closer_kind(secs[-1][0]) else ""
    former = {}
    for o, _ in oseq:
        for m in FORMER.finditer(o):
            former.setdefault(m.group(1), o)
    for s, pi in dseq:
        # certainty, in words the first list did not have
        for m in ABSOLUTE_MORE.finditer(s):
            if not re.search(rf"\b{re.escape(m.group(0))}\b", otext, re.I):
                out.append(find("facts.certainty", s, f"{m.group(0)!r} is new certainty the original does not claim"))
        # a value the original marks as old ("raised … from $9.99") used as the current one, unless the sentence says
        # it is old, or the original sentence this one comes from holds that value as current
        for x, src in former.items():
            # (case-blind since v3: round 3's "From $9.99 up" passed as a current value only by this bug)
            if not has(s, x) or re.search(r"\b(?:from|was|were|until|before|previously|formerly|used to be|had been|old)\s+"
                                          r"(?:the |a )?(?:[a-z]+ ){0,2}" + re.escape(x), s, re.I):
                continue
            top = align((content(s) | nums(s)) - {x}, [(o, set()) for o, _ in oseq], 1)
            if top and has(top[0][0], x):
                continue
            out.append(find("facts.former-value", s, f"{x} is a former value in the original (“{src[:100]}”), not the current one"))
        if closer_text and s in closer_text:
            continue
        # the original sentence this one comes from: most shared words, then the earlier one (the body, not a
        # closing list that restates it)
        scored = [(overlap(s, o), -k) for k, (o, _) in enumerate(oseq)]
        if not scored:
            continue
        (n, r), k = max(scored)
        k = -k
        if n < 3 or r < 0.5:
            continue
        o, opi = oseq[k]
        # a hedge the original puts on this statement survives: in the clause of the original that shares the claim
        cl = max(re.split(r"[,;:](?=\s)| but | and ", o), key=lambda c: overlap(s, c))
        cn, cr = overlap(s, cl)
        hs = sorted({m.group(0).lower() for m in JUDGEMENT_HEDGE.finditer(cl)})
        if hs and cn >= 3 and cr >= 0.5 and not JUDGEMENT_HEDGE.search(s) and not HEDGE.search(s):
            out.append(find("facts.hedge-dropped", s, f"the original hedges this ({', '.join(hs)}): “{cl.strip()[:100]}”; the draft states it flat"))
        # a worked-out figure ("That makes a full read worth about half a sale") keeps at least one of its inputs:
        # a figure from its paragraph in the original (or, for a "That…" opening one, the sentence before it)
        # (or says what it is true for in so many words: "In IngramSpark's own example, …", "For a 300-page book, …")
        scoped = re.match(r"^(?:For|If|When|In|On|At|With|Under|Given|Assuming)\b[^,]{3,120},", s)
        if (DEPENDS.match(o) or QUANT.search(o) or WORKED_OUT.search(o)) and not scoped:
            inputs = [t for t, p in oseq if p == opi]
            if DEPENDS.match(o) and k > 0 and oseq[k - 1][1] != opi:
                inputs.append(oseq[k - 1][0])
            need = {x for t in inputs for x in nums(t) if not re.fullmatch(r"(?:19|20)\d\d", x)}
            para = " ".join(t for t, p in dseq if p == pi)
            if need and not any(has(para, x) for x in need):
                out.append(find("facts.condition-dropped", s, f"the original works this out from figures ({', '.join(sorted(need))}) "
                                                              f"none of which stands with it here: what is it true for?"))
    # a quotation credited to someone: the original (or its sources) holds those words
    norm = lambda t: re.sub(r"[^a-z0-9]+", " ", t.lower()).strip()
    for b in blocks(dbody):
        if "<cite" not in b or not (b.startswith('<aside class="pull">') or (b.startswith("<blockquote") and 'class="excerpt"' not in b[:40])):
            continue
        who = text(re.search(r"<cite\b[^>]*>(.*?)</cite>", b, re.S).group(1))
        words = text(re.sub(r"<cite\b.*?</cite>", "", b, flags=re.S)).strip(" “”\"'")
        if norm(words) and norm(words) not in norm(with_sources):
            out.append(find("facts.quote", words, f"credited to {who}, but neither the original nor its sources hold these words"))
    return out

# ---------------------------------------------------------------- v3: what round 3 taught (2026-12-06)
# v2 caught 12 of 20 blind in round 3, 9 for the right reason; facts 4 of 8. Round 3 went where v2 never looked:
# - the SOURCE NOTES: Kobo's "45% below" became "35%"; Draft2Digital's "approximately 10%" lost its "approximately";
# - a name opening a sentence: "Midjourney made the picture…" (the name pattern skips sentence starts so that "The"
#   and "So" are not names; and "Written Word Media", which opens every sentence it stands in, so no check knew it);
# - "As the royalty map above shows": the rewrite had cut that map;
# - an unclosed </a> (caught only by luck).
# The fixes in place above: a family of first-person labels, "My" counted, a case-blind "from", attribution by the
# cited source. The checks below are written for those families. (Left to a person: a greengrocer's apostrophe
# and a dangling modifier.)

NOTE_HEDGE = re.compile(r"\b(?:approximately|about|around|roughly|nearly|almost|up to|at least|at most|typically|usually|"
                        r"estimated?|median|average|some|most)\b", re.I)
POINTER = re.compile(r"\b(?:the|this|that|our) ((?:[a-z][a-z'-]* ){0,3}(?:map|table|chart|graph|list|figure|picture|"
                     r"diagram|breakdown)) (?:above|below|earlier)\b", re.I)
POINTER_NEEDS = {"table": "<table", "chart": "<table", "graph": "<table", "breakdown": "<table", "list": "<ul",
                 "figure": "<figure", "picture": "<figure", "diagram": "<figure"}

_lt_known = {}
def lt_unknown(words):
    """The words LanguageTool's British spell checker does not know, or None when LanguageTool is not there."""
    ask = [w for w in words if w not in _lt_known]
    if ask:
        url = os.environ.get("LANGUAGETOOL_URL", "http://localhost:8081").rstrip("/") + "/v2/check"
        data = urllib.parse.urlencode({"language": "en-GB", "text": "\n".join(ask)}).encode()
        try:
            ms = json.load(urllib.request.urlopen(url, data=data, timeout=60))["matches"]
        except Exception:
            return None
        bad = {m["context"]["text"][m["context"]["offset"]:m["context"]["offset"] + m["context"]["length"]]
               for m in ms if m["rule"]["id"].startswith("MORFOLOGIK")}
        for w in ask:
            _lt_known[w] = w not in bad
    return {w for w in words if not _lt_known[w]}
VOID = {"br", "img", "hr", "meta", "link", "input", "source", "wbr", "col"}

def source_notes(raw):
    """{web address: (source id, note)} from the sources list."""
    sec = raw.split('<section class="sources">', 1)[-1] if '<section class="sources">' in raw else ""
    out = {}
    for i, li in re.findall(r'<li id="(s\d+)">(.*?)</li>', sec, re.S):
        u = re.search(r'href="([^"]+)"', li)
        n = re.search(r'<span class="src-note">(.*?)</span>', li, re.S)
        if u:
            out[u.group(1)] = (i, html.unescape(re.sub(r"<[^>]+>", "", n.group(1))).strip() if n else "")
    return out

def check_claims_v3(raw_draft, raw_orig):
    out = []
    # the source notes are facts too: each note says what the original's note for the same source says
    dn, on = source_notes(raw_draft), source_notes(raw_orig)
    for u, (i, note) in dn.items():
        if u not in on:
            out.append(find("facts.source-note", note or u, f"source {i[1:]} ({u}) is not in the original's list: a new source is a new fact"))
            continue
        onote = on[u][1]
        for n in sorted(nums(note) - nums(onote)):
            out.append(find("facts.source-note", note, f"source {i[1:]}'s note says {n}; the original's note for this source does not"))
        for h in sorted({m.group(0).lower() for m in NOTE_HEDGE.finditer(onote)} - {m.group(0).lower() for m in NOTE_HEDGE.finditer(note)}):
            out.append(find("facts.source-note", note, f"the original's note for source {i[1:]} says {h!r}; this one dropped it"))
    dbody = raw_draft.split("\n---\n", 1)[-1].split('<section class="sources">')[0]
    obody = raw_orig.split("\n---\n", 1)[-1].split('<section class="sources">')[0]
    otext = text(obody)
    dtext = text(dbody)
    lower_words = set(re.findall(r"\b[a-z][a-z'-]+\b", otext + " " + dtext))
    dseq = ordered_sentences(dbody)
    # a name opening a sentence is checked like any other: not in the original, never in lower case in either
    # text, and a word the British dictionary does not know in lower case ("part" is a word, so "Part of that is
    # true" opens with a word; "midjourney" is not, so "Midjourney made the picture" opens with a name. The
    # dictionary knows "Midjourney" capitalised, which is why the test is on the lower case.)
    firsts = {}
    for s, _ in dseq:
        m = re.match(r"([A-Z][\w+&.-]*(?: [A-Z][\w+&.-]*)*)", s)
        if m:
            first = re.sub(r"'s$", "", m.group(1)).rstrip(".")
            w = first.split()[0]
            if w.lower() not in lower_words and first not in otext and w not in otext:
                firsts.setdefault(w, []).append((first, s))
    unknown = lt_unknown(sorted({w.lower() for w in firsts})) if firsts else set()
    if unknown is None:
        out.append(find("skipped.new-name-first", "", "LanguageTool not reachable: names opening a sentence not checked"))
        unknown = set()
    for w in sorted(w for w in firsts if w.lower() in unknown):
        for first, s in firsts[w]:
            out.append(find("facts.new-name", s, f"{first!r} is not in the original"))
    # a pointer at something the article no longer has ("as the royalty map above shows")
    heads = " ".join(re.findall(r"<(?:h2|figcaption|th|caption)[^>]*>(.*?)</", dbody, re.S)) + " " + \
            " ".join(re.findall(r'alt="([^"]*)"', dbody))
    for s, _ in dseq:
        for p in POINTER.finditer(s):
            noun = p.group(1).split()[-1].lower()
            if noun in POINTER_NEEDS:
                if POINTER_NEEDS[noun] not in dbody:
                    out.append(find("shape.pointer", s, f"points at “{p.group(0)}”, but the article has no {noun}"))
            elif not (content(p.group(1)) - {stem(noun)}) & content(heads):
                out.append(find("shape.pointer", s, f"points at “{p.group(0)}”, which no heading, caption or picture here names"))
    return out

def check_markup(body):
    """Every element closes, in order: an unclosed <a> turns the rest of a paragraph into a link."""
    from html.parser import HTMLParser
    class P(HTMLParser):
        def __init__(self):
            super().__init__(convert_charrefs=True)
            self.stack, self.bad = [], []
        def handle_starttag(self, tag, attrs):
            if tag not in VOID:
                self.stack.append((tag, self.getpos()[0]))
        def handle_endtag(self, tag):
            if tag in VOID:
                return
            if self.stack and self.stack[-1][0] == tag:
                self.stack.pop()
                return
            self.bad.append((tag, self.getpos()[0], self.stack[-1][0] if self.stack else None))
            for j in range(len(self.stack) - 1, -1, -1):
                if self.stack[j][0] == tag:
                    del self.stack[j:]
                    break
    p = P()
    p.feed(body)
    p.close()
    lines = body.split("\n")
    line = lambda n: text(lines[n - 1])[:300] if 0 < n <= len(lines) else ""
    out = [find("shape.markup", line(n), f"</{t}> closes while <{o}> is still open" if o else f"a stray </{t}>") for t, n, o in p.bad]
    out += [find("shape.markup", line(n), f"<{t}> is never closed") for t, n in p.stack]
    return out

# ---------------------------------------------------------------- v4: AI-writing patterns, and the sources themselves
#
# Added 2026-12-06 (V: "find about these skills and use them in our editor"). The patterns are adapted from:
#   humanizer           github.com/blader/humanizer (MIT, (c) 2025 Siqi Chen), after Wikipedia's "Signs of AI writing"
#   stop-slop           github.com/hardikpandya/stop-slop (MIT, (c) 2025 Hardik Pandya)
#   claude-blog         github.com/AgriciDaniel/claude-blog (MIT, (c) 2025-2026 AgriciDaniel): the phrase list and
#                       hedge stacking of skills/blog/references/ai-slop-detection.md, and blog-factcheck's rule that a
#                       claim is checked on the page it cites
#   AI-Research-SKILLs  github.com/Orchestra-Research/AI-Research-SKILLs (MIT): ml-paper-writing's filler words
# Their notices are in NOTICE beside this file. oh-story-claudecode (also MIT) was read too: its lists are for Chinese
# web fiction, so nothing of it applies to these articles.
#
# Not adopted, because a Beuk rule says otherwise: stop-slop's "cut quotables" (the shape wants one pull quote);
# humanizer's "as of [date]" (a price carries its date); curly quotes and a rule between sections (Beuk's typesetting
# and shape); "kill all adverbs" (Hemingway counts them already, at most 3); "lazy extremes" (facts.certainty
# compares them with the original); forced triads (humanizer §6, stop-slop): tried on the 26 live articles on
# 2026-12-06, 31 hits, nearly all concrete lists such as "EPUB, PDF and MOBI", so a pattern cannot tell them apart. Every pattern is a lead for a person: humanizer itself keeps a contrast that
# corrects a belief the reader holds, and leaves a watched phrase alone inside a quotation, a title or a name, so
# quoted words and titles (<em>) are not read here.

def _p(*alts):
    return re.compile(r"(?<![\w’'-])(?:" + "|".join(alts) + r")(?![\w’'-])", re.I)

AP = r"['’]"
SLOP = [  # (check, where the rule comes from, pattern, what to do)
    ("slop.contrast", "humanizer §1, stop-slop", re.compile(
        r"\bnot (?:just|only|merely|simply)\b[^.;:]{1,90}?\bbut\b"
        r"|\b(?:it|this|that)(?:" + AP + r"s| is| was) not\b[^.;]{1,60}?[,;] (?:it|this|that)(?:" + AP + r"s| is| was)\b"
        r"|\b(?:is|are|was|were)(?:n" + AP + r"t| not)\b[^.;:,]{1,60}?\bbut\b"
        r"|\b(?:does|do|did)(?:n" + AP + r"t| not) mean\b[^.]{0,80}\.\s+(?:It|This|That) means\b"
        r"|\b(?:is|are|was|were)(?:n" + AP + r"t| not) (?:a|an|the)\b[^.;]{0,60}\.\s+(?:It|They|He|She|This|That)(?:"
        + AP + r"s|" + AP + r"re| is| are| was| were)\b"
        r"|\bthe (?:[\w-]+ )?(?:question|answer|problem|point|issue|test|mistake|lesson|story) (?:is|was)(?:n" + AP + r"t| not)\b"
        r"|\bstops? being\b[^.]{1,40}\band starts? being\b"
        r"|\bnot\b[^.;:]{1,50}, (?:only|just|merely)\b"
        r"|,\s+not\s+(?:a |an |the )?[\w’'-]+(?:\s[\w’'-]+){0,2}\s*(?:[.:;]|$)", re.I | re.M),
     "a not-X-but-Y contrast; keep it only if the negative half corrects a belief the reader holds, or both halves "
     "carry facts; otherwise state the point"),
    ("slop.saying", "humanizer §3, stop-slop", _p(
        r"the real (?:question|issue|problem|answer|story|point|lesson|test|risk|win|reason)", r"at (?:its|the) core",
        r"in reality", r"what really matters", r"the heart of the matter", r"the deeper (?:issue|question|problem|truth)",
        r"the (?:language|currency|architecture) of", r"the (?:uncomfortable )?truth is", r"the reality is"),
     "a saying that sounds deep; state the specific claim"),
    ("slop.run-up", "humanizer §4, stop-slop", _p(
        r"let" + AP + r"s (?:dive|explore|break (?:this|it) down|be honest|look at)", r"here" + AP + r"s (?:the thing|what|why|how)",
        r"here is (?:the thing|what you need)", r"the thing is", r"real talk", r"without further ado", r"it turns out",
        r"let me be clear", r"now let" + AP + r"s", r"can we talk about", r"I" + AP + r"m going to be honest",
        r"the (?:hard|new|tricky|easy|good|bad|fun|scary|interesting|surprising) part (?:is|was)",
        r"the part (?:that matters|worth \w+)"),
     "a run-up before the point; make the point"),
    ("slop.no-one", "humanizer §5", _p(
        r"I" + AP + r"m not saying", r"to be clear", r"don" + AP + r"t get me wrong", r"this is not to say",
        r"this (?:isn" + AP + r"t|is not) (?:mainly |really )?about", r"some (?:might|may|would) (?:say|argue)",
        r"a tempting approach", r"one might be tempted", r"you might think", r"it would be easy to"),
     "an answer to an objection nobody raised; state the claim, or cut it"),
    ("slop.crutch", "stop-slop, humanizer §2", _p(
        r"let that sink in", r"read that again", r"this matters because", r"make no mistake",
        r"here" + AP + r"s why (?:that|this|it) matters", r"that (?:distinction|difference) matters", r"that is the real win",
        r"plot twist", r"you already know this", r"let me walk you through", r"in this (?:section|article|post),? (?:we|I)",
        r"as we" + AP + r"ll see", r"the rest of this (?:article|essay|post)", r"I want to explore",
        r"the reasons are structural", r"the implications are (?:significant|profound|huge)", r"the stakes are (?:high|real)",
        r"the consequences are real", r"a feature,? not a bug", r"it" + AP + r"s worth (?:noting|mentioning)",
        r"it is worth (?:noting|mentioning)", r"it" + AP + r"s important to note", r"it is important to note",
        r"at the end of the day", r"when it comes to", r"in a world where", r"in today" + AP + r"s", r"ever-evolving"),
     "filler that announces instead of saying; cut it and say the thing"),
    ("slop.chatbot", "humanizer §22", _p(
        r"I hope this helps", r"great question", r"you" + AP + r"re absolutely right", r"let me know (?:if|whether)",
        r"would you like (?:me|to)", r"want me to", r"should I continue", r"Certainly!", r"Of course!"),
     "chat residue; remove the wrapper"),
    ("slop.knowledge-limit", "humanizer §23", _p(
        r"(?:as of|up to) my last (?:training|knowledge|update)", r"while specific details", r"based on (?:the )?available information",
        r"not publicly available", r"not widely (?:documented|disclosed|known)", r"in the (?:provided|available) sources",
        r"it is believed that", r"maintains a low profile", r"keeps (?:personal )?details private"),
     "a gap filled with a guess; say what the source does not show, or cut it"),
    ("slop.inflated", "humanizer §13", _p(
        r"stands? as a testament", r"a testament to", r"a (?:pivotal|crucial|defining) moment",
        r"plays? a (?:key|crucial|pivotal|vital|central) role", r"underscores? (?:its|the) importance", r"reflects? a broader",
        r"(?:enduring|lasting) legacy", r"(?:sets?|setting) the stage for", r"evolving landscape", r"indelible mark",
        r"continues? to thrive", r"the future looks bright", r"exciting times (?:lie )?ahead", r"a step in the right direction",
        r"marking a (?:pivotal|turning|new)"),
     "significance claimed, not shown; keep the fact, drop the dressing"),
    ("slop.sales", "humanizer §16", _p(
        r"rich (?:cultural|heritage|history|tapestry)", r"profound", r"exemplif(?:y|ies)", r"commitment to", r"natural beauty",
        r"nestled", r"in the heart of", r"groundbreaking", r"renowned", r"diverse array", r"breathtaking",
        r"must-(?:visit|read|have)", r"stunning"),
     "sales language; say what the thing is"),
    ("slop.copula", "humanizer §18", _p(
        r"serves? as", r"serving as", r"stands? as", r"functions? as", r"operates? as", r"boasts?", r"a powerful way"),
     "a long phrase where is, are or has would do"),
    ("slop.shallow-ing", "humanizer §15", re.compile(
        r",\s+(?:highlighting|underscoring|emphasi[sz]ing|ensuring|reflecting|symboli[sz]ing|contributing to|cultivating|"
        r"fostering|encompassing|showcasing)\b", re.I),
     "an -ing phrase bolted on to sound deeper; keep the fact, cut the phrase unless the source says it"),
    ("slop.ai-word", "humanizer §12, claude-blog, stop-slop", _p(
        r"additionally", r"align(?:s|ed)? with", r"bolster(?:ed|s)?", r"crucial(?:ly)?", r"deep dive", r"delv(?:e|es|ed|ing)",
        r"enduring", r"enhanc(?:e|es|ed|ing)", r"garner(?:s|ed)?", r"interplay", r"intricate", r"intricacies",
        r"key (?:role|factor|takeaway|insight|driver|component)", r"(?:digital|publishing|evolving|current|competitive|media|literary) landscape",
        r"meticulous(?:ly)?", r"pivotal", r"quietly", r"robust", r"showcas(?:e|es|ed|ing)", r"tapestry", r"testament",
        r"underscor(?:e|es|ed|ing)", r"vibrant", r"valuable", r"game-?changer", r"revolutioni[sz](?:e|es|ed|ing)",
        r"transformative", r"cutting-edge", r"state-of-the-art", r"harness(?:es|ing)? the power", r"unlock(?:s|ed|ing)?",
        r"leverag(?:e|es|ed|ing)", r"seamless(?:ly)?", r"multifaceted", r"comprehensive guide", r"furthermore", r"moreover",
        r"navigat(?:e|es|ing) (?:the )?(?:challenges|complexit\w+|landscape)", r"unpack(?:s|ed|ing)?", r"lean(?:s|ed)? into",
        r"double down", r"take a step back", r"moving forward", r"circle back", r"on the same page"),
     "a word language models overuse; use the plain word, unless this is the right word here"),
    ("slop.filler", "stop-slop, AI-Research-SKILLs", _p(
        r"literally", r"genuinely", r"honestly", r"actually", r"deeply", r"truly", r"fundamentally", r"inherently",
        r"inevitably", r"interestingly", r"importantly", r"basically", r"essentially"),
     "an empty intensifier; cut it"),
    ("slop.false-agency", "stop-slop", _p(
        r"the data (?:tells|shows|says) (?:us)?", r"the market rewards", r"the decision emerges", r"the conversation (?:moves|shifts)",
        r"the culture shifts", r"a complaint becomes"),
     "a thing doing a person's work; name who does it"),
]
HEDGES = re.compile(r"\b(?:may|might|could|often|typically|generally|usually|perhaps|somewhat|likely|potentially|arguably|"
                    r"possibly|probably|tends? to)\b", re.I)

def slop_blocks(body):
    """[(kind, text)] of what a reader reads, with quoted words and titles taken out: the freebie prompt, tables,
    citations, “quotations” and <em> titles are someone else's words."""
    s = re.sub(r'<blockquote class="excerpt">.*?</blockquote>', "", body, flags=re.S)
    s = re.sub(r"<(table|cite)\b.*?</\1>", "", s, flags=re.S)
    s = re.sub(r"<em>.*?</em>", "Title", s, flags=re.S)
    out = []
    for kind, x in re.findall(r"<(h2|p|li|figcaption)\b[^>]*>(.*?)</\1>", s, flags=re.S):
        t = re.sub(r"“[^”]*”", "“…”", text(x))
        if t:
            out.append((kind, t))
    return out

def check_slop(body):
    out = []
    bl = slop_blocks(body)
    for kind, t in bl:
        for check, src, pat, what in SLOP:
            for m in pat.finditer(t):
                out.append(find(check, sentence_at(t, m.start()), f"{m.group(0).strip()!r}: {what} ({src})"))
        if kind != "p":
            continue
        for s in sentences(t):
            if len(HEDGES.findall(s)) >= 3:
                out.append(find("slop.hedge-stack", s, f"{len(HEDGES.findall(s))} hedges in one sentence; keep only those "
                                "the source supports (humanizer §9, claude-blog)"))
            if re.fullmatch(r"(?:Full stop|Period)\.", s):
                out.append(find("slop.crutch", s, "an emphasis crutch; cut it (stop-slop)"))
            if re.fullmatch(r"(?:It|They|He|She|That|This) (?:did|does|do|is|was|were|are|has|have|had|could|would|will|can)"
                            r"(?:n" + AP + r"t| not)\.", s):
                out.append(find("slop.fragment", s, "a denial standing alone for drama; fold it into the sentence that "
                                "carries the fact (humanizer §2, stop-slop)"))
    n = sum(f["check"] == "slop.contrast" for f in out)
    for f in out:
        if f["check"] == "slop.contrast":
            f["message"] += f"; {n} in this article" + (", which reads as a formula" if n > 3 else "")
    # dashes: one is weak alone; several are the tell (humanizer §8)
    dashes = [(t, m.start()) for _, t in bl for m in re.finditer(r"—|(?<=\s)–(?=\s)|(?<=\s)--(?=\s)", t)]
    if len(dashes) >= 2:
        out += [find("slop.dash", sentence_at(t, i), f"{len(dashes)} dashes in the article; use a comma, colon, full stop "
                     "or brackets (humanizer §8, stop-slop)") for t, i in dashes]
    # rhythm by rule: the same opening three times running, and rows of fragments (humanizer §2, §7)
    ss = [s for kind, t in bl if kind == "p" for s in sentences(t)]
    for i in range(len(ss) - 2):
        a, b, c = (x.split()[0].lower().strip("“”\"'") if x.split() else "" for x in ss[i:i + 3])
        if a and a == b == c and a not in ("the", "a", "an") and (i == 0 or ss[i - 1].split()[:1] != ss[i].split()[:1]):
            out.append(find("slop.openings", " ".join(ss[i:i + 3])[:200], f"three sentences in a row open with {a!r}; "
                            "merge them or change the subject (humanizer §7)"))
        if all(len(x.split()) <= 4 for x in ss[i:i + 3]):
            out.append(find("slop.fragments", " ".join(ss[i:i + 3]), "a row of short fragments; merge them into one "
                            "sentence with the claim (humanizer §2, stop-slop)"))
    # the same short closer after section after section (humanizer §2; stop-slop: "every paragraph ends punchily")
    intro, secs = sections(blocks(body))
    body_secs = [s for s in secs if s[0] != "Sources" and not closer_kind(s[0])]
    ends = []
    for h, bs in body_secs:
        ps = [b for b in bs if is_p(b)]
        if ps:
            last = sentences(text(ps[-1]))
            if last and len(last[-1].split()) <= 6:
                ends.append((h, last[-1]))
    if len(ends) >= 3:
        out += [find("slop.closer", e, f"{len(ends)} of {len(body_secs)} sections end on a short line like this one; vary "
                     "the endings, and cut a closer that only repeats its paragraph (humanizer §2, stop-slop)") for _, e in ends]
    return out

# ---- the sources themselves (claude-blog's blog-factcheck: a claim is checked on the page it cites)

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"

# Invisible in a browser but inside the words of a page's text: a soft hyphen in every long word (Butterick's
# pages), zero-width spaces and joiners. A PDF's text has ligatures (U+FB01 for fi).
INVISIBLE = dict.fromkeys(map(ord, "\u00ad\u200b\u200c\u200d\u2060\ufeff"))
LIGATURES = {"\ufb00": "ff", "\ufb01": "fi", "\ufb02": "fl", "\ufb03": "ffi", "\ufb04": "ffl", "\ufb05": "st", "\ufb06": "st"}

def _norm(s):
    s = html.unescape(s).translate(INVISIBLE)
    for k, v in LIGATURES.items():
        s = s.replace(k, v)
    s = s.replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"').replace(" ", " ")
    s = s.replace("—", "-").replace("–", "-")
    return re.sub(r"\s+", " ", s).strip().lower()

def page_text(raw):
    raw = re.sub(r"(?is)<(script|style|noscript|svg)[^>]*>.*?</\1>", " ", raw)
    raw = re.sub(r"(?i)<(br|p|div|li|h[1-6]|blockquote|tr|td|th)[^>]*>", "\n", raw)
    return re.sub(r"[ \t]+", " ", html.unescape(re.sub(r"<[^>]+>", " ", INLINE.sub("", raw))))

def _public(url):
    """claude-blog's guard: http or https, and a host that is not this machine or a private network."""
    import ipaddress, socket
    u = urllib.parse.urlparse(url)
    if u.scheme not in ("http", "https") or not u.hostname:
        return False
    try:
        addrs = {a[4][0] for a in socket.getaddrinfo(u.hostname, None)}
    except OSError:
        return False
    return all(ipaddress.ip_address(a.split("%")[0]).is_global for a in addrs)

def _cache_path(url, cache):
    import hashlib
    return Path(cache) / (hashlib.sha256(url.encode()).hexdigest()[:24] + ".json")

def _store(url, raw, cache, how):
    """Keep the page as it was read, with the day and the way, so a rerun reads the same words."""
    import datetime
    Path(cache).mkdir(parents=True, exist_ok=True)
    _cache_path(url, cache).write_text(json.dumps({"url": url, "read": datetime.date.today().isoformat(), "how": how,
                                                   "html": raw}, ensure_ascii=False), encoding="utf-8")

MIN_WORDS = 150   # fewer than this is a page built by script, or a block: not a page read
CJK = re.compile("[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]")

def page_words(t):
    """A page's length in words. Japanese, Chinese and Korean run a sentence together without spaces, so each of
    their characters counts as one: a page in Japanese is not "83 words"."""
    return len(t.split()) + len(CJK.findall(t))

def fetch_source(url, cache):
    """(the page's visible text, None) or (None, why it could not be read). A page read once is kept in the cache
    folder; a page that failed is tried again next run. A kept copy is held to the same floor as a fresh fetch (a
    copy put in by hand can be a script shell), and a short one is fetched again."""
    p = _cache_path(url, cache)
    if p.exists():
        t = page_text(json.loads(p.read_text(encoding="utf-8"))["html"])
        n = page_words(t)
        if n >= MIN_WORDS:
            return t, None
        t, why = _fetch_fresh(url, cache)
        return (t, None) if t is not None else (None, f"{why} (the kept copy has only {n} words)")
    return _fetch_fresh(url, cache)

def _fetch_fresh(url, cache):
    if url.lower().split("?")[0].endswith(".pdf"):
        return None, "a PDF, which this check does not read; check it by hand"
    if not _public(url):
        return None, "not a public http(s) address"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "en"})
        with urllib.request.urlopen(req, timeout=40) as r:
            if not _public(r.geturl()):
                return None, f"redirected to {r.geturl()}, not a public address"
            if "pdf" in r.headers.get("content-type", ""):
                return None, "a PDF, which this check does not read; check it by hand"
            raw = r.read(6_000_000).decode(r.headers.get_content_charset() or "utf-8", "replace")
        t = page_text(raw)
    except Exception as e:
        return None, f"could not fetch: {e}"
    n = page_words(t)
    if n < MIN_WORDS:
        return None, f"only {n} words came back (a page built by script, or a block); check it by hand"
    _store(url, raw, cache, "fetch")
    return t, None

def fetch_by_browser(urls, cache):
    """{url: (text, None) or (None, why)} through a real browser (fetchpages.mjs), for the pages a plain fetch could
    not read; {} when PLAYWRIGHT_CORE is not set."""
    if not urls or not os.environ.get("PLAYWRIGHT_CORE"):
        return {}
    with tempfile.TemporaryDirectory() as d:
        o = Path(d) / "pages.json"
        r = subprocess.run(["node", str(HERE / "fetchpages.mjs"), str(o), *urls], capture_output=True, text=True,
                           encoding="utf-8", timeout=120 + 70 * len(urls))
        if not o.exists():
            return {u: (None, f"the browser did not run: {r.stderr.strip()[:200]}") for u in urls}
        res = json.loads(o.read_text(encoding="utf-8"))
    out = {}
    for u in urls:
        v = res.get(u, {"error": "no result"})
        if "error" in v:
            out[u] = (None, f"the browser could not load it: {v['error'][:160]}")
            continue
        t = page_text(v["html"]); n = page_words(t)
        if not _public(v["final"]):
            out[u] = (None, f"the browser ended at {v['final']}, not a public address")
        elif v["status"] >= 400 or n < MIN_WORDS:
            out[u] = (None, f"refused even a browser (HTTP {v['status']}, {n} words); check it by hand")
        else:
            _store(u, v["html"], cache, "browser")
            out[u] = (t, None)
    return out

def _forms(f):
    """The ways a page may write a figure: 70% as "70 percent", $20 as "US$20" or "20 USD"."""
    out = {f}
    if f.endswith("%"):
        out |= {f[:-1] + " percent", f[:-1] + " per cent", f[:-1] + " %"}
    if f[:1] in "$£€":
        out |= {f[1:] + " usd", "us" + f}
        if re.fullmatch(r".\d[\d,]*", f):
            out.add(f + ".00")                                  # £93 on a page that prices it £93.00
    if re.fullmatch(r"\d+(?:\.\d+){2,}", f):
        out.add("v" + f)                                        # version 5.4.0 on a release page's v5.4.0
    return out

PERCENT_WORDS = re.compile(r"(\d)\s?(?:percent|per cent)\b", re.I)   # "145 percent" is the figure 145%

def check_sources(raw, cache):
    urls = source_urls(raw)
    texts, why = {}, {}
    for i, u in urls.items():
        t, w = fetch_source(u, cache)
        if t is None:
            why[i] = w
        else:
            texts[i] = _norm(t)
    retry = [urls[i] for i, w in why.items() if not w.startswith(("a PDF", "not a public"))]
    for i, (t, w) in [(i, r) for u, r in fetch_by_browser(retry, cache).items() for i in urls if urls[i] == u]:
        if t is None:
            why[i] += f"; {w}"
        else:
            texts[i] = _norm(t); del why[i]
    out = [find("skipped.source", urls[i], f"source {i[1:]}: {w}") for i, w in sorted(why.items(), key=lambda x: int(x[0][1:]))]
    if not texts:
        return out + [find("skipped.sources", "", "no source page could be read")]
    unread = f"; {len(why)} of {len(urls)} could not be read" if why else ""
    body = raw.split("\n---\n", 1)[-1].split('<section class="sources">')[0]
    marked = re.search(r'href="#s\d+"', body) is not None
    # a quotation of four words or more is on a source page, word for word (claude-blog: exact match or not found);
    # quoted inside a quotation, the page's “free” becomes ‘free’: the marks change, not the words
    marks = lambda t: t.replace('"', "'")
    quoted = {i: marks(t) for i, t in texts.items()}
    for s, q, ids in quotations(body):
        if len(q.split()) < 4:
            continue
        nq = marks(_norm(q).strip(" .,;:!?"))
        where = [quoted[i] for i in ids if i in quoted] or list(quoted.values())
        if not any(nq in t for t in where):
            scope = f"the page this sentence cites ({', '.join(sorted(ids))})" if ids and any(i in texts for i in ids) \
                else f"any of the {len(texts)} source pages read{unread}"
            own = "" if any(nq in t for t in quoted.values()) else \
                ": a quotation to find, or the article's own words in quotation marks (then nothing to fix)"
            out.append(find("facts.source-quote", s, f"“{q}” is not on {scope}, word for word{own}"))
    seen = set()
    for s, ids in claims(body):
        # a figure in a sentence that cites a source is on that source's page; in an article without citation
        # marks (the blog hides them, #179), a figure is on one of the pages read
        cited = [texts[i] for i in ids if i in texts]
        pages = cited or (list(texts.values()) if not marked else [])
        for f in figures(PERCENT_WORDS.sub(r"\1%", s)) if pages else []:
            if (f, tuple(sorted(ids))) in seen:
                continue
            seen.add((f, tuple(sorted(ids))))
            if not any(has(t, _norm(x)) for t in pages for x in _forms(f)):
                where = (f"the page this sentence cites ({', '.join(sorted(i for i in ids if i in texts))})" if cited
                         else f"any of the {len(texts)} source pages read{unread}")
                out.append(find("facts.source-figure", s, f"{f} is not on {where}: the article's own arithmetic "
                                "(then show the working), or a figure to check against the source"))
    return out


# ---- v4 shape: what round 4 slipped past (r4-13, r4-19)

def check_shape_v4(raw):
    """Read from the file as written, citation marks and all."""
    out = []
    body = raw.split("\n---\n", 1)[-1]
    head, _, sec = body.partition('<section class="sources">')
    ids = re.findall(r'<li id="(s\d+)">', sec)
    for m in re.finditer(r'href="#(s\d+)"', head):
        if m.group(1) not in ids:
            out.append(find("shape.citation", sentence_at(text(head), len(text(head[:m.start()]))),
                            f"a citation to {m.group(1)}, which the sources list does not have ({len(ids)} sources)"))
    intro, secs = sections(blocks(re.sub(r"<sup\b.*?</sup>", "", head, flags=re.S)))
    secs = [s for s in secs if s[0] != "Sources"]
    for h, bl in (secs[:-1] if secs and closer_kind(secs[-1][0]) else secs):
        last = [b for b in bl if b != "<hr />"]
        if last and not last[-1].startswith("<figure"):
            out.append(find("shape.picture-closes", h, "the section does not end on its picture: the shape closes each "
                            "section with one, then the rule"))
    return out

# ---------------------------------------------------------------- v5: what round 5 slipped past
#
# Written 2026-12-06 after round 5 (V: "Keep going"). Each check is a shape, not a phrase, where a shape exists: a
# word swapped inside a closed set (a month for a month, monthly for yearly), the sources list read against the
# original's, an order whoever it is addressed to.

def _set(pairs, flags=re.I):
    """[(pattern, canonical)] -> [(compiled, canonical)]; a member never matches inside a longer hyphenated word
    ("published" is not inside "self-published")."""
    return [(re.compile(r"(?<![\w-])(?:" + p + r")(?![\w-])", flags), c) for p, c in pairs]

MONTHS = "January February March April May June July August September October November December".split()
SWAP_SETS = {
    "month": _set([(m, m) for m in MONTHS], 0),
    "period": _set([(r"daily|a day|per day|each day", "day"), (r"weekly|a week|per week|each week", "week"),
                    (r"monthly|per month|each month|a month", "month"), (r"quarterly|a quarter", "quarter"),
                    (r"yearly|annual|annually|per year|each year|a year", "year")]),
    "region": _set([(r"US|U\.S\.|United States|American", "US"), (r"UK|United Kingdom|British", "UK"),
                    (r"Canada|Canadian", "Canada"), (r"Australia|Australian", "Australia"), (r"India|Indian", "India"),
                    (r"Germany|German", "Germany"), (r"Europe|European|EU", "Europe")], 0)
              + _set([(r"worldwide|global|globally|international|internationally|every marketplace|all marketplaces",
                       "worldwide")]),
    "format": _set([(r"ebooks?|e-books?", "ebook"), (r"paperbacks?", "paperback"), (r"hardbacks?|hardcovers?", "hardback"),
                    (r"audiobooks?", "audiobook")]),
    "author": _set([(r"self-published|self-publishing (?:authors?|writers?)|indie (?:authors?|writers?)", "self-published"),
                    (r"traditionally published|traditional (?:authors?|publishing)", "traditionally published"),
                    (r"published (?:authors?|writers?)", "published (any route)"), (r"hybrid (?:authors?|publishers?)", "hybrid")]),
    "direction": _set([(r"rais(?:e|es|ed|ing)|rose|increas(?:e|es|ed|ing)|lift(?:s|ed)?", "up"),
                       (r"lower(?:s|ed|ing)?|cuts?|fell|decreas(?:e|es|ed|ing)|drop(?:s|ped)?|reduc(?:e|es|ed|ing)", "down")]),
    "bound": _set([(r"minimum|at least|no less than|floor", "at least"), (r"maximum|at most|up to|no more than|ceiling|cap", "at most")]),
    "unit": _set([(r"(?:per|a|each) copy|per sale|a sale", "per copy"), (r"(?:per|a|each) page", "per page"),
                  (r"(?:per|a|each) minute", "per minute"), (r"(?:per|a|each) (?:reader|subscriber|customer)", "per reader")]),
    "renewal": _set([(r"renews? (?:itself|automatically)|automatic(?:ally)? renew\w*|auto-renew\w*", "renews by itself"),
                     (r"ends? (?:by itself|automatically)|expires?|lapses?|opt in|opts in", "ends unless renewed")]),
}
ADDITION_MATTERS = {"region", "author"}   # scope: a store's US fund is not the worldwide one ("ebook" for "book" is not)

def canon(set_name, t):
    return {c for p, c in SWAP_SETS[set_name] if p.search(t)}

def source_entries(raw):
    """[{id, url, title, note}] from the sources list, in order."""
    sec = raw.split('<section class="sources">', 1)[-1] if '<section class="sources">' in raw else ""
    out = []
    for i, li in re.findall(r'<li id="(s\d+)">(.*?)</li>', sec, re.S):
        u = re.search(r'href="([^"]+)"', li)
        t = re.search(r'<span class="src-title">(.*?)</span>', li, re.S)
        n = re.search(r'<span class="src-note">(.*?)</span>', li, re.S)
        out.append({"id": i, "url": u.group(1) if u else "", "title": text(t.group(1)) if t else "",
                    "note": text(n.group(1)) if n else ""})
    return out

def _fm(raw):
    return dict(re.findall(r"^(\w+): (.*)$", raw[4:].split("\n---\n", 1)[0], re.M)) if raw.startswith("---\n") else {}

FIG_QUAL = re.compile(r"((?:[$£€]\s?)?\d[\d,.]*%?)((?:\s+(?!and\b|or\b|to\b|in\b|on\b|of\b|for\b)[\w’'-]+){1,3})")
RESTRICT = re.compile(r"\b(only|solely|exclusively|never|always)\b", re.I)
RESTRICT_ADJ = re.compile(r"\b(the|her|his|its|their|my|our|your|an|one['’]s)\s+(only)\b", re.I)   # "her only novel"

def check_v5_facts(raw_draft, raw_orig):
    out = []
    dbody = raw_draft.split("\n---\n", 1)[-1].split('<section class="sources">')[0]
    obody = raw_orig.split("\n---\n", 1)[-1].split('<section class="sources">')[0]
    oclaims = claims(obody)
    intro, secs = sections(blocks(dbody))
    closer_text = text("\n".join(secs[-1][1])) if secs and closer_kind(secs[-1][0]) else ""
    # 1. a word swapped inside a closed set, against the original sentences this one comes from
    for s, _ in claims(dbody):
        if closer_text and s in closer_text:
            continue
        near = align(content(s) | nums(s), oclaims, 3)
        if not near:
            continue
        ot = " ".join(o for o, _ in near)
        # the words that qualify a figure ("5,699 published authors"): against the same figure in the original
        for m in FIG_QUAL.finditer(s):
            fig, tail = m.group(1), m.group(2)
            otails = [x.group(2) for o, _ in oclaims for x in FIG_QUAL.finditer(o) if x.group(1) == fig]
            if not otails:
                continue
            for name in SWAP_SETS:
                d = canon(name, tail)
                os_ = [canon(name, t) for t in otails]
                if d and all(o and not (d & o) for o in os_):
                    out.append(find("facts.swap", s, f"{name}: “{fig} {tail.strip()}” here; the original's {fig} is "
                                    f"“{otails[0].strip()}”"))
        # a restriction the original sentences do not make ("comes only from readers who finish")
        # judged only where the sentence rewords an original one (most of its words are there): new material
        # read from a new source has no original to narrow. 0.4 is set from three cases (round 5's plant at
        # 0.45, new sentences in the too-late rewrite at 0.30); the blind rounds test it.
        # and against those sentences only: a neighbour about something else may hold its own "only"
        cs = content(s)
        src = " ".join(o for o, _ in near if len(cs & content(o)) / max(1, len(cs)) >= 0.4)
        adj = {m.group(2).lower() for m in RESTRICT_ADJ.finditer(s)}
        added = {w.lower() for w in RESTRICT.findall(s)} - {w.lower() for w in RESTRICT.findall(src)} - adj
        if src and added and not re.search(r"\bnot only\b", s, re.I):
            out.append(find("facts.restriction", s, f"“{', '.join(sorted(added))}” narrows the claim; the original sentences "
                            "it comes from do not say it"))
        for name in SWAP_SETS:
            d, o = canon(name, s), canon(name, ot)
            if d - o and o - d:
                out.append(find("facts.swap", s, f"{name}: this says {', '.join(sorted(d - o))}; the original sentences it "
                                f"comes from say {', '.join(sorted(o - d))}"))
            elif d - o and not o and name in ADDITION_MATTERS:
                out.append(find("facts.swap", s, f"{name}: this adds {', '.join(sorted(d - o))}, which the original "
                                "sentences it comes from do not say"))
    # 2. the sources list, entry by entry against the original's: its title, its link, its note
    de, oe = source_entries(raw_draft), source_entries(raw_orig)
    by_url = {e["url"]: e for e in oe}
    norm_t = lambda t: re.sub(r"[^a-z0-9]+", " ", html.unescape(t).replace("’", "'").lower()).strip()
    o_titles = [norm_t(e["title"]) for e in oe]; d_titles = [norm_t(e["title"]) for e in de]
    by_title = {norm_t(e["title"]): e for e in oe if e["title"] and o_titles.count(norm_t(e["title"])) == 1}
    seen = {}
    for e in de:
        if e["url"] in seen:
            out.append(find("facts.source-link", e["title"] or e["url"], f"sources {seen[e['url']][1:]} and {e['id'][1:]} "
                            "link to the same page"))
        seen.setdefault(e["url"], e["id"])
        o = by_url.get(e["url"])
        if o and e["title"] and o["title"] and norm_t(e["title"]) != norm_t(o["title"]):
            out.append(find("facts.source-title", e["title"], f"source {e['id'][1:]}'s title is not the original's for this "
                            f"page, “{o['title']}”: a title is quoted from its page"))
        t = by_title.get(norm_t(e["title"])) if d_titles.count(norm_t(e["title"])) == 1 else None
        if t and t["url"] != e["url"]:
            out.append(find("facts.source-link", e["title"], f"the original links “{t['title']}” to {t['url']}; this list "
                            f"links it to {e['url']}"))
        if o:
            for name in SWAP_SETS:
                d, w = canon(name, e["note"]), canon(name, o["note"])
                if d - w and (w - d or name in ADDITION_MATTERS):
                    out.append(find("facts.source-note", e["note"], f"source {e['id'][1:]}'s note says {', '.join(sorted(d - w))}"
                                    + (f"; the original's says {', '.join(sorted(w - d))}" if w - d else "; the original's does not")))
    # 3. the front matter a rewrite keeps: the cover and its size, the category, where it came from
    df, of = _fm(raw_draft), _fm(raw_orig)
    for k in ("thumbnail", "thumbnailWidth", "thumbnailHeight", "category", "importedFrom"):
        if k in df and k in of and df[k].strip() != of[k].strip():
            out.append(find("shape.front-matter", f"{k}: {df[k]}", f"{k} is {df[k]!r}; the original's is {of[k]!r}, and a "
                            "rewrite keeps it"))
    return out

THIRD_ORDER = re.compile(r"\b(?:[Aa]uthors?|[Ww]riters?|[Ss]elf-publishers?|[Nn]ovelists?|[Pp]oets?|[Aa]nyone|[Ee]veryone|"
                         r"[Ee]ach (?:author|writer)|[Ee]very (?:author|writer)|[Tt]he (?:author|writer)|[Aa]n? (?:author|writer)|"
                         r"[Pp]eople|[Ww]e)\b[^.;:!?]{0,60}?\b(?:should|must|need to|needs to|ought to|has to|have to|had better)\b")
REPORTING = re.compile(r"\b(?:says?|said|requires?|required|asks?|tells?|according to|rules?|terms|policy|polic(?:ies)|"
                       r"agreement|contract|guidelines?|insists?|expects?|stipulates?)\b", re.I)
SCENE = re.compile(r"^(?:In|Within|Across|Throughout) (?:the|today['’]s|this|our|an?) (?:[\w-]+ ){0,2}(?:world|realm|"
                   r"landscape|age|era|field|space|arena|sphere|universe|domain|ecosystem|industry|business|game)\b|"
                   r"^(?:In|Within|Across|Throughout) (?:the|today['’]s|this|our|an?) (?:ever-?)?(?:changing|evolving|shifting|"
                   r"fast-paced)\b")
NOT_VERB_ING = {"including", "according", "during", "regarding", "concerning", "following", "excluding", "considering",
                "pending", "notwithstanding", "something", "nothing", "anything", "everything", "morning", "evening",
                "spring", "string", "thing", "king", "bring", "ring", "sing", "wing", "ceiling", "building", "listing",
                "pricing", "printing", "publishing", "reading", "writing", "editing", "marketing", "funding", "spending",
                "earnings", "setting", "meaning", "beginning", "ending"}
REPORT_ING = {"saying", "calling", "noting", "warning", "arguing", "explaining", "describing", "stating", "telling",
              "asking", "claiming", "citing", "quoting", "writing", "adding", "answering", "replying", "insisting"}
THEN_THAN = re.compile(r"\b(?:more|less|fewer|rather|other|better|worse|greater|higher|lower|larger|smaller|longer|shorter|"
                       r"earlier|later|sooner|faster|slower|cheaper|dearer|bigger|easier|harder)\b[^.;:!?,]{1,40}?\bthen\b", re.I)
WORDY = re.compile(r"\b(?:refers? to the (?:practice|process|act) of|the (?:practice|process|act) of|in order to|(?:is|are|was|were) "
                   r"able to|due to the fact that|despite the fact that|in spite of the fact that|at this point in time|at the "
                   r"present time|for the purpose of|in the event that|with (?:regard|respect) to|prior to|in terms of|"
                   r"(?:give|gives|gave) consideration to|make it possible to|"
                   r"(?:making|make|makes|made) (?:it|them|a book|the book|books) available for sale|it should be noted)\b", re.I)
LITOTES = re.compile(r"\bnot (?:uncommon|unusual|unlike|unknown|unimportant|unreasonable|unhelpful|unheard of|unfair|untrue|"
                     r"unwelcome|unlikely|unsurprising|insignificant|inconsiderable|infrequent(?:ly)?|impossible|"
                     r"inconceivable|immaterial)\b|\bnot without\b", re.I)
LITOTES_OK = {"until", "under", "undo", "unless", "into", "inside", "instead", "including", "in", "unit", "units", "union",
              "unique", "universal", "universe", "university", "india", "index", "intend", "interest", "internal", "international",
              "interval", "instant", "instrumental", "intent", "intentional", "influent", "indent", "innocent", "incident",
              "incidental", "infant", "inhabitant", "ink", "inn", "integral", "intellectual", "inventive", "investment", "invent"}

def check_v5_prose(fm, body, raw_draft, prompts_text):
    out = []
    intro, secs = sections(blocks(body))
    secs_nos = [s for s in secs if s[0] != "Sources"]
    closer = secs_nos[-1] if secs_nos and closer_kind(secs_nos[-1][0]) else None
    # an order, whoever it is addressed to ("Authors … should budget"), outside the closer and quotations
    scope = intro + [b for s in secs_nos if s is not closer for b in s[1]]
    for b in scope:
        if is_p(b) or b.startswith('<aside class="pull">'):
            t = re.sub(r"“[^”]*”", "“…”", text(re.sub(r"<em>.*?</em>", "Title", b, flags=re.S)))
            for s in sentences(t):
                if THIRD_ORDER.search(s) and not REPORTING.search(s):
                    out.append(find("voice.order", s, "an order addressed to authors in the third person; write the finding "
                                    "instead (section 4)"))
    # the rule between sections: every heading after the first follows an <hr />
    for (h0, b0), (h1, _) in zip(secs_nos, secs_nos[1:]):
        if not b0 or b0[-1] != "<hr />":
            out.append(find("shape.rule", h1, f"no <hr /> between “{h0}” and “{h1}”"))
    # the Freebie says which picture its prompt made: the cover is prompt 1, at the top
    if closer and closer_kind(closer[0]) == "freebie" and prompts_text:
        cb = "\n".join(closer[1]); ex = re.sub(r"\s+", " ", excerpt_text(cb))
        parts = re.split(r"(?m)^## (\d+)\. ", prompts_text)
        n = next((int(parts[i]) for i in range(1, len(parts) - 1, 2) if ex and ex[:120] in re.sub(r"\s+", " ", parts[i + 1])), None)
        says = text(re.sub(r'<blockquote class="excerpt">.*?</blockquote>', "", cb, flags=re.S))
        at_top = re.search(r"\b(?:at the top|the cover|top of)\b", says, re.I)
        at_end = re.search(r"\b(?:last|final|bottom|closing) (?:picture|image)|\bat the (?:end|bottom)\b", says, re.I)
        if n == 1 and at_end or n and n > 1 and at_top:
            out.append(find("shape.freebie-picture", says[:160], f"the prompt is number {n} in the prompts file "
                            f"({'the cover, at the top' if n == 1 else 'a section picture'}), but the Freebie names another picture"))
    # sentences: then for than, wordy phrases, double negatives; the opener that sets a scene; a gloss tail
    for kind, t in slop_blocks(body):
        t = re.sub(r"‘[^’]*’", "‘…’", t)
        for s in sentences(t):
            for m in THEN_THAN.finditer(s):
                out.append(find("prose.then-than", s, f"“{m.group(0)}”: a comparison takes than, not then"))
            for m in WORDY.finditer(s):
                out.append(find("prose.wordy", s, f"“{m.group(0)}”: say it in fewer words"))
            for m in LITOTES.finditer(s):
                if m.group(0).split()[-1].lower() not in LITOTES_OK:
                    out.append(find("prose.double-negative", s, f"“{m.group(0)}”: say the positive plainly"))
            if kind == "p" and SCENE.search(s):
                out.append(find("slop.scene-opener", s, "a scene set before the point (“In the world of…”); start with the point "
                                "(humanizer §4, stop-slop)"))
            m = re.search(r",\s+(\w+ing)\b([^,;:]*)[.!?]$", s)
            if kind == "p" and m and m.group(1).lower() not in NOT_VERB_ING | REPORT_ING and len(m.group(2).split()) >= 3 \
                    and len(s[:m.start()].split()) >= 5 and not re.search(r"[“”‘\"]|…", m.group(2)) \
                    and not re.search(r"\d|[$£€%]", m.group(2)) and not re.search(r"\b[A-Z][a-z]", m.group(2)):
                out.append(find("slop.gloss-tail", s, f"“, {m.group(1)}{m.group(2)}”: a tail that tells the reader what to make "
                                "of the fact; keep it only if a source says it (humanizer §15)"))
    return out

def check(path, original_body, prompts_text, previous_closer, hem=None, original_raw=None, sources_cache=None):
    fm, body = load(path)
    rt = reading_text(body)
    raw_file = Path(path).read_text(encoding="utf-8")
    out = check_shape(fm, body, prompts_text, previous_closer) + check_shape_v4(raw_file) + check_voice(body) + check_slop(body)
    out += check_v5_prose(fm, body, raw_file, prompts_text)
    # the markup check reads the file as written: load() has already taken the citation marks out
    out += check_markup(Path(path).read_text(encoding="utf-8").split("\n---\n", 1)[-1])
    out += check_facts(body, original_body) if original_body is not None else [find("skipped.facts", "", "no --original given")]
    if original_raw is not None:
        raw = Path(path).read_text(encoding="utf-8")
        out += check_claims(raw, original_raw) + check_claims_v2(raw, original_raw) + check_claims_v3(raw, original_raw) + check_fixed(fm, raw, original_raw)
        out += check_v5_facts(raw, original_raw)
    out += check_sources(raw_file, sources_cache) if sources_cache else [find("skipped.sources", "", "no --sources given: "
                                                                       "quotations and figures not checked on the pages they cite")]
    out += check_openers(rt) + check_grammar(rt) + check_languagetool(rt) + check_write_good(rt)
    if hem is not False:
        out += check_hemingway(hem)
    return out

def main():
    a = argparse.ArgumentParser()
    a.add_argument("drafts", nargs="+")
    a.add_argument("--original"); a.add_argument("--prompts"); a.add_argument("--previous-closer")
    a.add_argument("--hemingway", action="store_true"); a.add_argument("--json")
    a.add_argument("--sources", nargs="?", const=os.environ.get("BEUK_SOURCES_CACHE") or str(Path.home() / ".cache" / "beuk-editor-sources"),
                   help="read each cited page and check quotations and figures on it; pages are kept in this folder")
    o = a.parse_args()
    original_body = load(o.original)[1] if o.original else None
    original_raw = Path(o.original).read_text(encoding="utf-8") if o.original else None
    prompts_text = Path(o.prompts).read_text(encoding="utf-8") if o.prompts else None
    names = {d: Path(d).name.replace(".post.html", "").replace(".html", "") for d in o.drafts}
    hems = run_hemingway({names[d]: reading_text(load(d)[1]) for d in o.drafts}) if o.hemingway else None
    results = {}
    for d in o.drafts:
        hem = (hems or {}).get(names[d]) if o.hemingway else False
        results[names[d]] = check(d, original_body, prompts_text, o.previous_closer, hem, original_raw, o.sources)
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
