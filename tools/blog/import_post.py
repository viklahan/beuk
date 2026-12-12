#!/usr/bin/env python3
"""Beuk Blog: bring a post, as it was written, into content/blog/en/ as Beuk serves it.

A post arrives as a self-contained page (a folder with one .html, its own masthead, footer, logo,
stamp and Google Fonts, a tb* picture and a fact-check.md). This writes

  content/blog/en/<YYYY-MM-DD>-<slug>/post.html      front matter + the article as a clean fragment
  content/blog/en/<YYYY-MM-DD>-<slug>/thumb.jpg      the tb* picture, at most 1600 px on its long side
  content/blog/en/<YYYY-MM-DD>-<slug>/thumb-640.jpg  the same, 640 px wide, for the blog's index
  content/blog/en/<YYYY-MM-DD>-<slug>/pic-<n>.jpg    an inline picture, where the post has them (below),
  content/blog/en/<YYYY-MM-DD>-<slug>/pic-<n>-640.jpg  at most 1600 px, and 640 px wide

INLINE PICTURES (V, 2026-12-03). A folder may hold pictures for inside the article: inline*.jpeg (or .jpg,
.png, .webp), and a pictures.txt saying where each goes, one line each:

  inline1bestllm.jpeg | Why “best” keeps moving

the picture's file, a bar, then the heading of the section it belongs to (straight or curly quotes alike).
The picture goes after that section's first paragraph, as <figure class="pic">, numbered pic-1, pic-2, ...
in reading order; in a section with no paragraph (a list), after its first block. A label (p.label) is not a
paragraph: a picture never stands between a label and the list it names. It has no words of its own: alt="" (an illustration, as the article's lead picture is).
A line may add a third field, "| after: <words>" (V, 2026-12-05): the picture then goes after the one block
of that section holding those words (for a list item, after its list), not after the first paragraph.
No picture goes in the article's last section, the closing list (V, 2026-12-05: "we do not need to put any
images after we provide the end list to the reader"). Bottom up, the page reads sources, stamp, the closing
list, the Beuk-mark break, then the last picture, which ends the section before the closing one.
An inline* picture without a line, a line naming no file or no heading, two pictures in one section, a
picture in the last section, or a section with nothing in it stops the run. A pic-* file an earlier run wrote and this one does not is
removed.

  python tools/blog/import_post.py <post folder> [<post folder> ...] [--out content/blog/en]
                                  [--date-from-page | --date-from-folder]

The folder's date and the page's dateline must agree, or the run stops. --date-from-page serves a post
whose folder says otherwise on the page's date, and says so for each one (V, 2026-12-03: four posts whose
folders were renamed after the pages were dated; the pages' dates were chosen). --date-from-folder serves
it on the folder's date instead, and says so for each one (V, 2026-12-04: "I've changed the folder dates
of the articles … just follow the folder names", one post a day). The served dateline is the front
matter's date either way; the word check still reads the page's own dateline as written.

WORD FOR WORD. The title, standfirst, meta line, article, "How this was made" line and sources come
across unchanged and in order: the run compares the words of what it read with the words of what it
wrote and stops on any difference. Only markup changes:
  - the post's own masthead, footer, watermark, logo and stamp pictures and fonts are dropped (the
    site's shell, faces and stamp take their place);
  - the markup variants the posts have been written in become one set (BLOCK_CLASSES, SOURCE_SPANS);
    in the "sheet" posts (<article class="sheet">, the article in its div.essay) the ornaments become
    section breaks, the pull quote the blog's own; the stamp's picture stays behind (the blog shows its
    own) and its caption goes to the front matter as stampCaption, shown under the blog's stamp;
  - a link to another post's claude.ai artifact becomes that post's /blog address, mapped from the
    artifact address each post's fact-check.md records (its first lines); an artifact link without a
    record stops the run, as does any claude.ai link;
  - source anchors become s1, s2, ... and links lose target and rel;
  - in the sources written as a linked title, a publisher line and a note (a.src-t, span.src-p, the
    posts of 17-21 November), the title is the blog's src-title holding its link and the publisher
    line its src-pub, each on a line of its own as the page set them; the page's "↩" back-links
    (a.src-back, to the note's own anchor, which the blog does not keep) are dropped, each checked
    to be exactly that;
  - every source is then set out one way (V, 2026-12-05): its title, linked to the work; a line with its
    publisher and the site the link goes to; a line with the writer's note. An address written out as
    a link's words (https://..., kdp.amazon.com/en_US/...) is not printed: the title links there, and
    the site's name (www. dropped) follows the publisher, unless the publisher line already ends in a
    site's name. In a note, such an address shows the site's name, still linked. The full stops and
    the "and" that stood between the parts go with it. Each source is checked word for word against
    itself as written, but for exactly those pieces (one_source, check_source).
  - the 5 December posts (header.masthead, p.opening, h3 > span.num, sup.cite marks to #source-<n>,
    div.divider ornaments, figure.table-wrap, blockquote.pull, ul.checklist, p.how-made; sources as
    a.src-title + span.pub + a.back): the same set, the ornaments as section breaks, the numbers kept in
    the headings' words, the ↩ (a.back, to #cite-<n>-<k>) dropped as src-back is. Their pages carry
    their own pictures as data (figure.art): page art, left behind like the stamp; the blog's pictures
    are the folder's tb* and inline* files;
  - the three posts of 5 December's evening (V: "apply the fixes and import them") put the whole page in
    the <article> (article.card, article.page, or article inside div.sheet): its header, h1, meta line,
    standfirst, cover, stamp or seal, made line (p.closing, p.closing-note), the sources' heading and
    list (h2.sources-title + ol.sources), watermark, hr.rule and footer are each taken as what they are,
    and the rest is the article. Their breaks are div.break and div.section-break (the Beuk mark between
    rules: an <hr>), a note's mark may be a.cite, and a source is a.title or a link, then span.pub or
    span.source-meta, then the note, bare or as span.supports. A separator that opens a source's part
    ("— KDP Help", "· The Elements…") goes, as the full stops between parts do. Their back-links may
    point at #c<n><letter> (li#s<n>);
  - 5 December's second batch (six posts, V: "teach the importer the three new markups too") adds: the
    article in article > main, between a header (h1, meta line, cover) and a footer that holds a plain
    <h2>Sources</h2> and ol.sources (the heading is known by its words; beside <main>, <article> may hold
    only chrome); sources as li#src<n> with marks to #src<n>; div.section-mark breaks; and the page's
    pictures as figure.art holding a file, which are its placed pictures (PAGE PICTURES), not page art.
    A ↩ (a.back) goes only when it points at the one mark in the text that links to its own source,
    however the page names its marks (#cite-4-1, #cite-5, #cite9-1, #c3a);
PAGE PICTURES. Those pages place their own pictures as files (figure.inline, figure.art, or a bare figure):
an <img> with alt text and, in two of them, a <figcaption> of the writer's words. V, 2026-12-05 ("keep
captions + alt"): such a page's pictures ARE the blog's. Each stays where the page puts it, as
<figure class="pic"> with the page's alt and its caption (word for word, in the check), numbered pic-1,
pic-2, ... in reading order; the page's figure.cover is the lead picture, its alt and caption going to the
front matter (thumbnailAlt, thumbnailCaption). A folder whose page places pictures takes no inline* files
or pictures.txt, and a page cover with a tb* beside it stops the run: which is the lead is a decision.
CORRECTIONS. corrections.json lists corrections to a writer's page (a figure, a release), each with what
it rests on. They are made to the page before it is read, so the word check and every later re-import
keep them; each must match the page exactly once, or the run stops, and the run says each one it made.
The writer's own copy keeps its old words.
An element, class or link the lists below do not know stops the run, by name: a new kind of thing in a
post is a decision, never something to drop quietly. fact-check.md is never copied: it is the
writer's private record, and this repository is public.
"""
import argparse
import datetime
import html
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}
OPTIONAL_END = {"p", "li"}  # elements whose end tag HTML lets a writer leave out

# ---------------------------------------------------------------- a small, strict tree

class Node:
    def __init__(self, tag, attrs, parent):
        self.tag, self.attrs, self.parent, self.children = tag, dict(attrs), parent, []

    def classes(self):
        return set((self.attrs.get("class") or "").split())


class Builder(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node("#root", [], None)
        self.cur = self.root

    def handle_starttag(self, tag, attrs):
        if tag in OPTIONAL_END and self.cur.tag == tag:  # <p>a<p>b: the first p ends
            self.cur = self.cur.parent
        n = Node(tag, attrs, self.cur)
        self.cur.children.append(n)
        if tag not in VOID:
            self.cur = n

    def handle_startendtag(self, tag, attrs):
        self.cur.children.append(Node(tag, attrs, self.cur))

    def handle_endtag(self, tag):
        if tag in VOID:
            return
        n = self.cur
        while n is not self.root and n.tag != tag:
            if n.tag not in OPTIONAL_END:
                raise ValueError(f"</{tag}> closes <{n.tag}>: the page's markup is broken here")
            n = n.parent
        if n is self.root:
            raise ValueError(f"stray </{tag}>")
        self.cur = n.parent

    def handle_data(self, data):
        self.cur.children.append(data)


def parse(source):
    b = Builder()
    b.feed(source)
    b.close()
    return b.root


def walk(node):
    for c in node.children:
        if isinstance(c, Node):
            yield c
            yield from walk(c)


def find(root, pred):
    return next((n for n in walk(root) if pred(n)), None)


def text(node, blocks=False):
    """The words in a node. blocks=True counts a block's edges as spaces, as a reader sees them."""
    if isinstance(node, str):
        return node
    if node.tag in ("style", "script"):
        return ""
    inner = "".join(text(c, blocks) for c in node.children)
    return f" {inner} " if blocks and node.tag in BLOCK else inner


def words(s):
    return s.replace("·", " · ").split()


# ---------------------------------------------------------------- what a post may hold

# block and inline elements the blog serves, and the classes each may carry after mapping
ALLOWED = {
    "p": {"lede", "label"}, "h2": set(), "h3": set(), "hr": set(), "ul": {"check"}, "ol": {"check"}, "li": set(),
    "blockquote": {"excerpt"}, "cite": set(), "aside": {"pull"}, "div": {"example", "tablewrap"},
    "table": set(), "caption": set(), "thead": set(), "tbody": set(), "tr": {"grp"}, "th": set(), "td": set(),
    "a": set(), "b": set(), "strong": set(), "i": set(), "em": set(), "code": set(), "small": set(),
    "sup": set(), "sub": set(), "br": set(), "span": {"src-title", "src-pub", "src-note"},
    "section": {"sources"},
}
# a class as written -> the class served (None: the class is dropped, the element kept)
BLOCK_CLASSES = {
    ("p", "dropcap"): "lede", ("p", "lede"): "lede", ("p", "label"): "label",
    ("ul", "check"): "check", ("ol", "check"): "check",
    ("div", "example"): "example", ("div", "tablewrap"): "tablewrap",
    ("blockquote", "excerpt"): "excerpt", ("aside", "pull"): "pull",
    ("sup", "ref"): None,
    # the "sheet" posts (article.sheet > div.essay): lead + first is the opening paragraph with its drop
    # capital; plain is a bulleted list (the page draws its bullets as diamonds); tbl wraps a table
    ("p", "lead"): "lede", ("p", "first"): "lede", ("ul", "plain"): None, ("div", "tbl"): "tablewrap",
    # a table row that names the group of rows under it ("Sans serifs"), one cell across the table
    ("tr", "grp"): "grp",
    # the 5 December posts: p.opening is the opening paragraph, ul.checklist the check list, sup.cite a note's mark
    ("p", "opening"): "lede", ("ul", "checklist"): "check", ("sup", "cite"): None,
    # 5 December's evening: a.cite is a note's mark, as sup.cite is
    ("a", "cite"): None,
}
SOURCE_SPANS = {"st": "src-title", "pub": "src-pub", "sp": "src-pub", "ss": "src-note", "sup": "src-note",
                "source-meta": "src-pub", "supports": "src-note"}
# a section break: brk; orn, divider (an ornament); break, section-break, section-mark (the Beuk mark between rules)
BREAKS = {"brk", "orn", "divider", "break", "section-break", "section-mark"}
# what opens a source's part and goes with it, as the full stops between parts do ("— KDP Help, Amazon")
PART_LEAD = r"[\s.·—–]*"
# ol start: a numbered list that carries on another's count across a heading (5., 9., 16.)
KEEP_ATTRS = {"a": {"href"}, "th": {"scope", "colspan", "rowspan"}, "td": {"colspan", "rowspan"}, "ol": {"start"}}
# data-label: a table cell's column name, repeated for the page's own narrow-screen layout (the words are the header's)
QUIET_ATTRS = {"target", "rel", "id", "aria-labelledby", "aria-label", "aria-hidden", "title", "data-label"}


def page_art_file(fig):
    """A figure.art whose one picture is a file (images/...), not data: 5 December's second batch. It is
    then the page's own placed picture, as figure.inline is (PAGE PICTURES); figure.art as data stays page art."""
    imgs = [k for k in fig.children if isinstance(k, Node) and k.tag == "img"]
    return len(imgs) == 1 and not imgs[0].attrs.get("src", "").strip().lower().startswith("data:")


class Out:
    def __init__(self, tag, attrs=None, children=None):
        self.tag, self.attrs, self.children = tag, attrs or {}, children or []


def pull_is_the_break(body):
    """The blog's shape (V, 2026-12-06): lede, pull quote, body. Before the first heading, a section break straight
    after the pull quote is not kept: the pull quote's two gold rules are the break (the Beuk editor's
    shape.hr-after-pull). A break after a pull quote further down the article stays."""
    out = []
    for n in body:
        if isinstance(n, Out) and n.tag == "hr" and not any(isinstance(m, Out) and m.tag == "h2" for m in out):
            prev = next((m for m in reversed(out) if not (isinstance(m, str) and not m.strip())), None)
            if isinstance(prev, Out) and prev.tag == "aside" and prev.attrs.get("class") == "pull":
                continue
        out.append(n)
    return out


class Importer:
    def __init__(self, slug, artifact_slugs):
        self.slug, self.artifact_slugs = slug, artifact_slugs
        self.dropped = {}
        self.links_mapped = []
        self.page_pictures = []  # (the picture's file as the page names it, its <img>), in reading order

    def note(self, what):
        self.dropped[what] = self.dropped.get(what, 0) + 1

    def href(self, h):
        m = re.fullmatch(r"#(?:s|src-?|source-)(\d+)", h)  # src9: 5 December's second batch
        if m:
            return f"#s{m.group(1)}"
        m = re.fullmatch(r"https://claude\.ai/artifact/([A-Za-z0-9]+)/?", h)
        if m:
            slug = self.artifact_slugs.get(m.group(1))
            if not slug:
                raise ValueError(f"a link to claude.ai artifact {m.group(1)} that no post's fact-check.md names")
            self.links_mapped.append((h, f"/blog/{slug}"))
            return f"/blog/{slug}"
        if "claude.ai" in h:
            raise ValueError(f"a claude.ai link the blog cannot serve: {h}")
        if h.startswith("#"):
            raise ValueError(f"an in-page link to {h}, which is not a source")
        return h

    def convert(self, node, in_sources=False, checklist=False):
        """The served form of one written node: a list of Out/str."""
        if isinstance(node, str):
            return [node]
        tag, cls = node.tag, node.classes()
        if tag in ("style", "script", "img"):
            self.note(f"<{tag}>")
            return []
        if tag == "section" and not in_sources:
            if cls - {"checklist"}:
                raise ValueError(f"<section class=\"{' '.join(sorted(cls))}\"> in the article")
            return self.kids(node, in_sources, checklist="checklist" in cls)
        if tag == "div" and cls & BREAKS:  # a section break; orn, divider: an ornament; break: the Beuk mark
            if text(node).strip():
                raise ValueError("a section break with words in it")
            self.note(f"div.{sorted(cls & BREAKS)[0]} -> <hr>")
            return [Out("hr")]
        if tag == "figure" and "art" in cls and not in_sources and not page_art_file(node):
            # the 5 December posts: the page's own pictures, set in it as data. They are page art, as the
            # stamp is; the blog's pictures are the folder's tb* and inline* files (V's, as for every post)
            if cls - {"art", "inline", "cover"} or text(node).strip() \
                    or [k.tag for k in node.children if isinstance(k, Node)] != ["img"]:
                raise ValueError(f"<figure class=\"{' '.join(sorted(cls))}\"> that is more than one picture")
            self.note("figure.art (the page's own picture)")
            return []
        if tag == "figure" and cls == {"table-wrap"} and not in_sources:  # a table's wrapper: the blog's own
            return [Out("div", {"class": "tablewrap"}, self.kids(node, in_sources))]
        if tag == "figure" and (cls <= {"inline"} or (cls == {"art", "inline"} and page_art_file(node))) and not in_sources:
            # a picture the page places itself, as a file (5 December's evening; V: "keep captions + alt"):
            # the blog's own, where the page puts it, with the page's alt and its caption's words
            kids = [k for k in node.children if isinstance(k, Node)]
            if [k.tag for k in kids] not in (["img"], ["img", "figcaption"]) \
                    or any(isinstance(k, str) and k.strip() for k in node.children):
                raise ValueError(f"<figure{' class=' + repr(' '.join(sorted(cls))) if cls else ''}> that is not one picture and its caption")
            img = kids[0]
            if set(img.attrs) - {"src", "alt"} or not img.attrs.get("src"):
                raise ValueError(f"a page picture <img> with {sorted(img.attrs)}, not a file and its alt text")
            out = Out("img", {"src": "", "width": "", "height": "", "alt": one_line(img.attrs.get("alt") or "")})
            self.page_pictures.append((img.attrs["src"], out))
            figure = Out("figure", {"class": "pic"}, [out])
            if len(kids) == 2:
                figure.children.append(Out("figcaption", {}, self.kids(kids[1], in_sources)))
            return [figure]
        if tag == "blockquote" and cls == {"pull"} and not in_sources:  # a pull quote: the blog's own aside.pull
            if set(node.attrs) - {"class"}:
                raise ValueError("<blockquote class=\"pull\"> with more than its class")
            return [Out("aside", {"class": "pull"}, self.kids(node, in_sources))]
        if tag == "span" and cls == {"num"} and not in_sources:  # a heading's number: its words stay in the heading
            self.note("span.num")
            return self.kids(node, in_sources)
        if tag == "div" and "tbl" in cls and node.parent is not None and node.parent.tag == "div" and "tbl" in node.parent.classes():
            self.note("div.tbl inside div.tbl")  # one table wrapped twice: one wrapper is served
            return self.kids(node, in_sources)
        if tag == "p" and "pull" in cls:  # the sheet posts' pull quote: the blog's own <aside class="pull">
            if cls - {"pull"} or set(node.attrs) - {"class"}:
                raise ValueError(f"<p class=\"{' '.join(sorted(cls))}\"> with more than a pull quote's class")
            return [Out("aside", {"class": "pull"}, [Out("p", {}, self.kids(node, in_sources))])]
        if tag == "a" and in_sources and cls in ({"src-t"}, {"src-title"}, {"title"}):  # a source's title, as a link to it
            if set(node.attrs) != {"class", "href"}:
                raise ValueError(f"<a class=\"{next(iter(cls))}\"> with {sorted(set(node.attrs) - {'class'})}, not only a link")
            return [Out("span", {"class": "src-title"},
                        [Out("a", {"href": self.href(node.attrs["href"])}, self.kids(node, in_sources))])]
        if tag == "span" and in_sources and cls == {"src-p"}:  # its publisher · domain: a line of its own on the page
            return [Out("br"), Out("span", {"class": "src-pub"}, self.kids(node, in_sources)), Out("br")]
        if tag == "span" and in_sources:
            if not cls:
                return self.kids(node, in_sources)
            if len(cls) != 1 or next(iter(cls)) not in SOURCE_SPANS:
                raise ValueError(f"<span class=\"{' '.join(sorted(cls))}\"> in the sources")
            return [Out("span", {"class": SOURCE_SPANS[next(iter(cls))]}, self.kids(node, in_sources))]
        if tag == "span" and node.parent is not None and node.parent.tag == "aside" and "pull" in node.parent.classes():
            return [Out("cite", {}, self.kids(node, in_sources))]  # the pull quote's attribution
        if tag == "span" and not cls:
            return self.kids(node, in_sources)
        if tag not in ALLOWED:
            raise ValueError(f"<{tag}{' class=' + repr(' '.join(sorted(cls))) if cls else ''}> is not something the blog serves yet")
        served = set()
        for c in cls:
            if (tag, c) not in BLOCK_CLASSES:
                raise ValueError(f"<{tag} class=\"{c}\"> is not something the blog serves yet")
            if BLOCK_CLASSES[(tag, c)]:
                served.add(BLOCK_CLASSES[(tag, c)])
        if checklist and tag in ("ul", "ol"):
            served.add("check")
        attrs = {}
        for k, v in node.attrs.items():
            if k == "class":
                continue
            if k in KEEP_ATTRS.get(tag, set()):
                if k == "start" and not re.fullmatch(r"[1-9]\d{0,3}", v):
                    raise ValueError(f"<ol start=\"{v}\">: a list starts at a number")
                attrs[k] = self.href(v) if k == "href" else v
            elif k in QUIET_ATTRS:
                self.note(f"{tag}[{k}]")
            else:
                raise ValueError(f"<{tag} {k}=…> is not something the blog serves yet")
        if served:
            attrs = {"class": " ".join(sorted(served)), **attrs}
        return [Out(tag, attrs, self.kids(node, in_sources))]

    def kids(self, node, in_sources=False, checklist=False):
        out = []
        for c in node.children:
            out.extend(self.convert(c, in_sources, checklist))
        return out


# ---------------------------------------------------------------- writing it out

BLOCK = {"p", "h2", "h3", "hr", "ul", "ol", "li", "blockquote", "aside", "div", "table", "caption",
         "thead", "tbody", "tr", "section", "figure", "figcaption"}
ROWS = {"ul", "ol", "table", "thead", "tbody", "section", "div", "aside", "blockquote"}


def esc_text(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace(" ", "&nbsp;")


def serialize(n):
    if isinstance(n, str):
        return esc_text(n)
    attrs = "".join(f' {k}="{html.escape(v, quote=True)}"' for k, v in n.attrs.items())
    if n.tag in VOID:
        return f"<{n.tag}{attrs} />"
    inner = [serialize(c) for c in n.children]
    if n.tag in ROWS and any(isinstance(c, Out) and c.tag in BLOCK for c in n.children):
        body = "\n".join(s for s, c in zip(inner, n.children) if not (isinstance(c, str) and not c.strip()))
        return f"<{n.tag}{attrs}>\n{body}\n</{n.tag}>"
    return f"<{n.tag}{attrs}>{''.join(inner)}</{n.tag}>"


def out_text(n):
    if isinstance(n, str):
        return n
    inner = "".join(out_text(c) for c in n.children)
    return f" {inner} " if n.tag in BLOCK else inner


def one_line(s):
    return " ".join(s.split())


MONTHS = {m: i for i, m in enumerate(["January", "February", "March", "April", "May", "June", "July", "August",
                                      "September", "October", "November", "December"], 1)}


def long_date(d):
    return f"{d.day} {[k for k, v in MONTHS.items() if v == d.month][0]} {d.year}"


def meta_line(category, d, minutes):
    return f"The Beuk Blog · {category} · {long_date(d)} · {minutes} min read"


# ---------------------------------------------------------------- the sources, in one form

def norm_address(s):
    """An address as compared: no scheme, no www., no trailing slash."""
    s = re.sub(r"^https?://", "", s.strip())
    return re.sub(r"^www\.", "", s).rstrip("/")


class Gen(str):
    """Words the importer puts in a source (the site's name): served as written, left out of the check."""


def is_address_link(n):
    """A link whose words are its own address written out: they begin with the site the link goes to
    (https://spiegel..., kdp.amazon.com/en_US/..., kobowritinglife.zendesk.com/…/3600..., "eur-lex.europa.eu,
    LEGISSUM:4403933"). A name the
    writer gave it (the introduction, daisy/ace, answer/107073) is not one."""
    if not (isinstance(n, Out) and n.tag == "a" and re.match(r"https?://", n.attrs.get("href", ""))):
        return False
    t = one_line(out_text(n))
    m = re.match(r"(?:https?://)?(?:www\.)?([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)(?=$|[^A-Za-z0-9.-])", t)
    return bool(m) and m.group(1).lower() == host_of(n.attrs["href"])


def host_of(href):
    from urllib.parse import urlsplit
    return re.sub(r"^www\.", "", urlsplit(href).hostname or "")


def is_span(n, cls):
    return isinstance(n, Out) and n.tag == "span" and n.attrs.get("class") == cls


def trim(pieces, lead=r"[\s.]*", tail=r"[\s]*"):
    """A field's pieces without the separators at its ends (spaces and the full stops between fields)."""
    pieces = [p for p in pieces]
    while pieces and isinstance(pieces[0], str) and not re.sub(rf"^{lead}", "", pieces[0]):
        pieces.pop(0)
    while pieces and isinstance(pieces[-1], str) and not re.sub(rf"{tail}$", "", pieces[-1]):
        pieces.pop()
    if pieces and isinstance(pieces[0], str):
        pieces[0] = re.sub(rf"^{lead}", "", pieces[0])
    if pieces and isinstance(pieces[-1], str):
        pieces[-1] = re.sub(rf"{tail}$", "", pieces[-1])
    return pieces


def links_in(pieces):
    out = []
    for p in pieces:
        if isinstance(p, Out):
            if p.tag == "a":
                out.append(p)
            out.extend(links_in(p.children))
    return out


def link_quoted_titles(title, hrefs, where):
    """Two or more addresses after a title that names as many works in quotes (“A” and “B”): each name
    links to its own address, in order."""
    if not all(isinstance(p, str) for p in title):
        raise ValueError(f"{where}: {len(hrefs)} addresses after a title that is more than words")
    text_ = "".join(title)
    quoted = list(re.finditer(r"“[^”]+”", text_))
    if len(quoted) != len(hrefs):
        raise ValueError(f"{where}: {len(hrefs)} addresses but {len(quoted)} titles in quotes to link them to")
    out, at = [], 0
    for m, h in zip(quoted, hrefs):
        out += [text_[at:m.start()], Out("a", {"href": h}, [m.group(0)])]
        at = m.end()
    return [p for p in out + [text_[at:]] if p != ""]


def one_source(kids, where):
    """A source as the blog shows every one (V, 2026-12-05: "maintain consistency ... instead of pasting
    full line urls"): its title, linked to the work; a line with its publisher and the site the link goes
    to; a line with the writer's note. The four ways the posts were written all carry title, publisher,
    (address), note in that order; this takes them apart and sets them out one way. The words are the
    writer's: only an address written out as a link's words goes (the title links there instead), with
    the full stops and the "and" that stood between the parts, and the site's name is added after the
    publisher. Returns (kids, the pieces taken out) for the check; the words put in are Gen."""
    ks = [k for k in kids if not (isinstance(k, str) and not k.strip())]
    seq = list(kids)
    while seq and isinstance(seq[0], str) and not seq[0].strip():
        seq.pop(0)
    dropped = set()  # the pieces taken out, by identity
    if not ks:
        raise ValueError(f"{where}: an empty source")
    # the title
    if is_span(seq[0], "src-title"):
        title, rest = list(seq[0].children), seq[1:]
    elif isinstance(seq[0], Out) and seq[0].tag in ("a", "cite") and not is_address_link(seq[0]):
        title, rest = [seq[0]], seq[1:]
    else:
        at = next((i for i, k in enumerate(seq) if is_span(k, "src-pub")), None)
        if at is None:
            raise ValueError(f"{where}: a source whose title cannot be told from the rest (no publisher line)")
        title, rest = seq[:at], seq[at:]
    # the publisher
    rest = [k for k in rest if not (isinstance(k, Out) and k.tag == "br")]
    while rest and isinstance(rest[0], str) and not rest[0].strip(". "):
        dropped.add(id(rest.pop(0)))
    if rest and is_span(rest[0], "src-pub"):
        pub, rest = list(rest[0].children), rest[1:]
    else:
        at = next((i for i, k in enumerate(rest) if is_address_link(k) or is_span(k, "src-note")), len(rest))
        pub, rest = rest[:at], rest[at:]
    # the addresses written out, straight after the publisher, and what stood between them
    hrefs = []
    while True:
        while rest and isinstance(rest[0], str) and re.fullmatch(r"[\s.,]*(?:and)?[\s.,]*", rest[0]):
            dropped.add(id(rest.pop(0)))
        if rest and is_address_link(rest[0]):
            a = rest.pop(0)
            hrefs.append(a.attrs["href"])
            dropped.add(id(a))
            continue
        break
    # the note: its own span, or the words left
    if len(rest) == 1 and is_span(rest[0], "src-note"):
        note = list(rest[0].children)
    else:
        note = rest
    if any(is_span(k, c) for k in title + pub for c in ("src-title", "src-pub", "src-note"))             or any(is_span(k, "src-title") for k in note):
        raise ValueError(f"{where}: a source part inside another")

    def in_note(pieces):
        """A note's own "Also:" source (designed-digital-books) keeps its words: its publisher's span is
        undone, and an address written out as a link's words becomes the site's name, still linked."""
        out = []
        for p in pieces:
            if is_span(p, "src-pub") or is_span(p, "src-note"):
                out += in_note(p.children)
            elif is_address_link(p):
                host = host_of(p.attrs["href"])
                said = one_line(out_text(p))
                if said == host:
                    out.append(p)
                else:
                    out.append(Out("a", {"href": p.attrs["href"]}, [Gen(host)]))
                    dropped.add(id(p))
            elif isinstance(p, Out):
                out.append(Out(p.tag, p.attrs, in_note(p.children)))
            else:
                out.append(p)
        return out
    note = in_note(note)
    title, pub, note = trim(title, tail=r"[\s.]*"), trim(pub, lead=PART_LEAD, tail=r"[\s.]*"), trim(note, lead=PART_LEAD)
    if hrefs:
        if links_in(title):
            raise ValueError(f"{where}: a linked title with an address written out as well")
        title = [Out("a", {"href": hrefs[0]}, title)] if len(hrefs) == 1 else link_quoted_titles(title, hrefs, where)
    first = links_in(title)
    if first and re.match(r"https?://", first[0].attrs["href"]):
        host = host_of(first[0].attrs["href"])
        said = one_line("".join(out_text(p) for p in pub))
        # "Amazon KDP Help, kdp.amazon.com" (the 5 December posts): the writer named the site after a comma;
        # it is set as every post's is, after a "·" (the comma goes, as the full stops between parts do).
        # Until 2026-12-05 the site was added a second time ("SIL International, openfontlicense.org ·
        # openfontlicense.org").
        site = r"[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+"
        m = re.fullmatch(rf"(.*\S), ({site})", said)
        if m and all(isinstance(p, str) for p in pub):
            pub, said = [m.group(1), Gen(" · "), m.group(2)], f"{m.group(1)} · {m.group(2)}"
        # a publisher line that already ends in a site's name keeps the writer's naming (the 17-21 November
        # posts give it: "webtypography.net" for webtypography.net.clagnut.com; "GOV.UK"; "SIL /
        # openfontlicense.org", whose slash is a word of the writer's and stays)
        if host and not re.fullmatch(site, said.split(" · ")[-1]) and not re.fullmatch(rf".*\S / {site}", said):
            pub = pub + [Gen(" · " + host if said else host)]
    out = [Out("span", {"class": "src-title"}, title)]
    if pub:
        out += [Out("br"), Out("span", {"class": "src-pub"}, pub)]
    if note:
        out += [Out("br"), Out("span", {"class": "src-note"}, note)]
    return out, dropped


def check_source(where, before, after, dropped):
    """Every word of the source as written is in the source as served, in order, but for the address and
    the separators taken out and the site's name put in; full stops and commas at a word's end aside
    (they stood between the parts), and the separators that opened a part (·, —, –: PART_LEAD)."""
    def norm(ws):
        return [w for w in (re.sub(r"[.,;]+$", "", w) for w in ws) if w and w not in ("·", "—", "–")]
    def spaced(n, skip):  # a space at every element's edges, on both sides alike: the parts are regrouped
        if skip(n):
            return " "
        return n if isinstance(n, str) else " " + "".join(spaced(c, skip) for c in n.children) + " "
    read = norm(words("".join(spaced(k, lambda n: id(n) in dropped) for k in before)))
    wrote = norm(words("".join(spaced(k, lambda n: isinstance(n, Gen)) for k in after)))
    if read != wrote:
        i = next((k for k, (x, y) in enumerate(zip(read, wrote)) if x != y), min(len(read), len(wrote)))
        raise ValueError(f"{where}: the words differ at word {i}: read {read[max(0, i - 5):i + 5]}, wrote {wrote[max(0, i - 5):i + 5]}")


# ---------------------------------------------------------------- one post

def artifact_map(root):
    """claude.ai artifact id -> blog slug, from each post folder's fact-check.md: a record that names
    exactly one artifact names the post's own (several would be ambiguous, and are not mapped)."""
    out = {}
    for d in sorted(p for p in root.iterdir() if p.is_dir()):
        fc = d / "fact-check.md"
        m = re.match(r"\d{4}-\d{2}-\d{2}-(.+)$", d.name)
        if not fc.exists() or not m:
            continue
        found = re.findall(r"claude\.ai/artifact/([A-Za-z0-9]+)", fc.read_text(encoding="utf-8"))
        if len(set(found)) == 1:
            out[found[0]] = m.group(1)
    return out


def drop_back_links(folder, root, sources, imp):
    """The page's "↩" after each source, back to the note that cites it: the blog keeps no anchor on the
    note, so the link is chrome. Each must be exactly that to go: a.src-back to #cite-<its source's id>
    (the note's own anchor); a.back to the one mark on the page that cites this source, that is, the
    element of that id is, or holds, a link to the source. That is read from the page, not from how it
    names its marks: #cite-4-1, #cite-5 (one mark a source), #cite9-1 (li#src9), #c3a (li#s3)."""
    by_id = {}
    for n in walk(root):
        if "id" in n.attrs:
            by_id.setdefault(n.attrs["id"], []).append(n)
    in_sources = {id(n) for n in walk(sources)}  # a mark is in the text, never in the list itself
    for li in [n for n in walk(sources) if n.tag == "li"]:
        for a in [c for c in li.children if isinstance(c, Node) and c.classes() & {"src-back", "back"}]:
            own, to = li.attrs.get("id", ""), a.attrs.get("href", "")
            if "src-back" in a.classes():
                ok = to == f"#cite-{own}"
            else:
                marks = by_id.get(to[1:], []) if to.startswith("#") else []
                ok = bool(own) and len(marks) == 1 and id(marks[0]) not in in_sources and any(
                    m.tag == "a" and m.attrs.get("href") == f"#{own}" for m in [marks[0], *walk(marks[0])])
            if a.tag != "a" or len(a.classes()) != 1 or text(a).strip() != "↩" or not ok:
                raise ValueError(f"{folder.name}: a back-link in source {li.attrs.get('id')!r} that is not its ↩ back to the text")
            li.children.remove(a)
            imp.note(f"a.{next(iter(a.classes()))} (the ↩ back to the note)")
    if any(n.classes() & {"src-back", "back"} for n in walk(sources)):
        raise ValueError(f"{folder.name}: a back-link that is not directly in a source")


CORRECTIONS = Path(__file__).resolve().with_name("corrections.json")


def load_corrections(path=CORRECTIONS):
    """slug -> [{from, to, why}]: corrections.json, if it is there."""
    import json
    if not path.exists():
        return {}
    data = json.loads(path.read_text(encoding="utf-8"))
    return {k: v for k, v in data.items() if not k.startswith("_")}


def load_rewritten(path=CORRECTIONS):
    """slug -> why: the articles rewritten in the repo (corrections.json's "_rewritten"). Their text lives in
    content/blog/en now, not in the writer's saved page, so the importer leaves them alone rather than bring the
    old text back (V, 2026-12-06: the articles rewritten as blogs). Their old corrections stay on record under
    "_absorbed"."""
    import json
    if not path.exists():
        return {}
    return json.loads(path.read_text(encoding="utf-8")).get("_rewritten", {})


def apply_corrections(slug, page, corrections):
    """The page with its listed corrections made: each 'from' must stand in it exactly once."""
    done = []
    for c in (corrections or {}).get(slug, []):
        n = page.count(c["from"])
        if n != 1:
            raise ValueError(f"{slug}: the correction {c['from'][:60]!r} is in the page {n} times, not once"
                             " (the page changed: check corrections.json)")
        page = page.replace(c["from"], c["to"])
        done.append(c["why"])
    return page, done


def import_post(folder, out_root, artifact_slugs, date_from_page=False, date_from_folder=False, corrections=None):
    m = re.match(r"(\d{4}-\d{2}-\d{2})-([a-z0-9]+(?:-[a-z0-9]+)*)$", folder.name)
    if not m:
        raise ValueError(f"{folder.name}: a post folder is named YYYY-MM-DD-slug, in lower case")
    folder_date, slug = datetime.date.fromisoformat(m.group(1)), m.group(2)
    pages = sorted(folder.glob("*.html"))
    if len(pages) != 1:
        raise ValueError(f"{folder.name}: expected one .html, found {len(pages)}")
    page, corrected = apply_corrections(slug, pages[0].read_text(encoding="utf-8"), corrections)
    root = parse(page)
    imp = Importer(slug, artifact_slugs)

    h1 = find(root, lambda n: n.tag == "h1")
    stand = find(root, lambda n: n.classes() & {"standfirst", "stand"})
    meta = find(root, lambda n: "meta" in n.classes() and n.tag in ("p", "div"))
    article = find(root, lambda n: n.tag == "article")
    # "How this was made": its own <p class="made">, or, in posts without one, the stamp's only line.
    # Where a post has both, the stamp's line is its caption ("Bound and checked at Beuk Studio Press.");
    # the sheet posts caption their stamp in a figcaption. The caption is served under the blog's stamp
    # (V, 2026-12-03). 5 December's evening writes it as p.closing or p.closing-note.
    own_made = find(root, lambda n: n.tag == "p" and n.classes() & {"made", "how-made", "closing", "closing-note"})
    seal_line = find(root, lambda n: n.tag == "p" and n.parent is not None and "seal" in n.parent.classes())
    made = own_made or seal_line
    caption = (seal_line if own_made is not None else None) or \
        find(root, lambda n: n.tag == "figcaption" and n.parent is not None and "stamp" in n.parent.classes())
    if caption is not None and any(isinstance(c, Node) for c in caption.children):
        raise ValueError(f"{folder.name}: the stamp's caption holds markup; the blog keeps it as plain text")
    sources = find(root, lambda n: "sources" in n.classes())
    if sources is not None and sources.tag == "ol":
        # 5 December's evening: the list is ol.sources, its heading the h2.sources-title just before it;
        # the two are read as one section, as every other post writes them
        sibs = [c for c in sources.parent.children if isinstance(c, Node)]
        head = sibs[sibs.index(sources) - 1] if sibs.index(sources) > 0 else None
        # (5 December's second batch: a plain <h2>Sources</h2>, the heading by its words)
        if head is None or head.tag not in ("h2", "h3") or not (
                "sources-title" in head.classes() or (not head.classes() and one_line(text(head)) == "Sources")):
            raise ValueError(f"{folder.name}: a list of sources with no 'Sources' heading just before it")
        wrapper = Node("section", [("class", "sources")], sources.parent)
        wrapper.children = [head, sources]
        sources = wrapper
    for what, n in (("h1", h1), ("standfirst", stand), ("meta line", meta), ("article", article),
                    ("'How this was made' line", made), ("sources", sources)):
        if n is None:
            raise ValueError(f"{folder.name}: no {what}")
    for n in (h1, stand):
        if any(isinstance(c, Node) for c in n.children):
            raise ValueError(f"{folder.name}: <{n.tag}> holds markup; the blog keeps the title and standfirst as plain text")
    drop_back_links(folder, root, sources, imp)

    title, standfirst, made_text = one_line(text(h1)), one_line(text(stand)), one_line(text(made))
    caption_text = one_line(text(caption)) if caption is not None else ""
    parts = [one_line(p) for p in text(meta).replace("·", "\n·\n").split("\n·\n")]
    if len(parts) != 4 or parts[0] != "The Beuk Blog":
        raise ValueError(f"{folder.name}: the meta line reads {text(meta)!r}, not 'The Beuk Blog · category · date · N min read'")
    category = parts[1]
    dm = re.fullmatch(r"(\d{1,2}) ([A-Z][a-z]+) (\d{4})", parts[2])
    rm = re.fullmatch(r"(\d+) min read", parts[3])
    if not dm or dm.group(2) not in MONTHS or not rm:
        raise ValueError(f"{folder.name}: cannot read the date or the reading time in {text(meta)!r}")
    page_date = datetime.date(int(dm.group(3)), MONTHS[dm.group(2)], int(dm.group(1)))
    date, redated = page_date, None  # date: the one served
    if page_date != folder_date:
        if date_from_folder:
            date, redated = folder_date, (folder_date, page_date, "folder")  # V, 2026-12-04: the folder's name decides
        elif date_from_page:
            redated = (folder_date, page_date, "page")  # V, 2026-12-03: the writer's dateline decides
        else:
            raise ValueError(f"{folder.name}: the page is dated {page_date}, the folder {folder_date}"
                             " (--date-from-page serves it on the page's date, --date-from-folder on the folder's)")
    kicker = find(root, lambda n: n.classes() & {"issue", "kicker"})
    if kicker is not None and one_line(text(kicker)) != category:
        raise ValueError(f"{folder.name}: the kicker says {text(kicker)!r}, the meta line {category!r}")
    minutes = int(rm.group(1))

    # the article: everything in <article> but the seal and the sources (one post keeps them inside);
    # in the sheet posts <article> is the whole page and the article is its div.essay. The stamp is
    # chrome wherever it stands (the blog shows its own); its caption is the front matter's stampCaption.
    essay = find(article, lambda n: n.tag == "div" and "essay" in n.classes())
    # 5 December's second batch: article > header (title block), main (the article), footer (the sources)
    mains = [c for c in article.children if isinstance(c, Node) and c.tag == "main"]
    if len(mains) > 1 or (mains and essay is not None):
        raise ValueError(f"{folder.name}: more than one place in <article> holds the article")
    essay = essay or (mains[0] if mains else None)
    # 5 December's evening keeps the whole page in <article>: its title block, cover, made line and sources'
    # heading are what they are, and its header, footer, watermark and the rule over the made line are
    # chrome. The page's own cover (a file, not data) is the lead picture, with its alt and caption.
    cover = find(article, lambda n: n.tag == "figure" and (
        n.classes() == {"cover"} or (n.classes() == {"art", "cover"} and page_art_file(n))))
    lead_src, lead_alt, lead_caption = None, "", None
    if cover is not None:
        kids = [k for k in cover.children if isinstance(k, Node)]
        if [k.tag for k in kids] not in (["img"], ["img", "figcaption"]) or set(kids[0].attrs) - {"src", "alt"} \
                or not kids[0].attrs.get("src"):
            raise ValueError(f"{folder.name}: a cover that is not one picture and its caption")
        lead_src, lead_alt = kids[0].attrs["src"], one_line(kids[0].attrs.get("alt") or "")
        if len(kids) == 2:
            if any(isinstance(c, Node) for c in kids[1].children):
                raise ValueError(f"{folder.name}: the cover's caption holds markup; the blog keeps it as plain text")
            lead_caption = kids[1]
    taken = {id(n) for n in (h1, stand, meta, made, caption, cover) if n is not None}
    taken |= {id(n) for n in sources.children if isinstance(n, Node)}  # h2.sources-title + ol.sources

    def chrome(c):
        cl = c.classes()
        return id(c) in taken or c.tag in ("header", "footer") or bool(cl & {"seal", "sources", "stamp", "watermark"}) \
            or (c.tag == "hr" and cl == {"rule"})
    if mains:  # beside <main>, <article> holds only chrome: nothing in it is left unread
        beside = [c for c in article.children if c is not mains[0] and ((isinstance(c, Node) and not chrome(c)) or (isinstance(c, str) and c.strip()))]
        if beside:
            raise ValueError(f"{folder.name}: <article> holds {beside[0].tag if isinstance(beside[0], Node) else repr(beside[0].strip()[:40])} beside its <main>")
    body_nodes = [c for c in (essay or article).children if not (isinstance(c, Node) and chrome(c))]
    for c in (essay or article).children:
        if isinstance(c, Node) and "stamp" in c.classes():
            kinds = [k.tag for k in c.children if isinstance(k, Node)]
            if not ((c.tag == "figure" and kinds == ["img", "figcaption"]) or (c.tag == "div" and kinds == ["img"])):
                raise ValueError(f"{folder.name}: a stamp that is more than a picture and its caption")
            imp.note("figure.stamp (its caption is served as stampCaption)" if c.tag == "figure" else "div.stamp (the page's stamp)")
    body = []
    for c in body_nodes:
        body.extend(imp.convert(c))
    while body and isinstance(body[0], str) and not body[0].strip():
        body.pop(0)
    kept = pull_is_the_break(body)
    if len(kept) != len(body):
        imp.note("<hr> after the introduction's pull quote (its own rules are the break)")
    body = kept

    # the sources: one heading, one numbered list, each entry s1, s2, ...
    heads = [n for n in sources.children if isinstance(n, Node) and n.tag in ("h2", "h3")]
    lists = [n for n in sources.children if isinstance(n, Node) and n.tag == "ol"]
    stray = [n for n in sources.children if (isinstance(n, Node) and n not in heads + lists) or (isinstance(n, str) and n.strip())]
    if len(heads) != 1 or len(lists) != 1 or stray:
        raise ValueError(f"{folder.name}: the sources are not one heading and one numbered list")
    items = []
    for i, li in enumerate((c for c in lists[0].children if isinstance(c, Node)), 1):
        # an id, where a post gives one, must be the entry's number (the sheet posts give none: no note points at them)
        if li.tag != "li" or ("id" in li.attrs and not re.fullmatch(rf"(?:s|src-?|source-){i}", li.attrs["id"])):
            raise ValueError(f"{folder.name}: source {i} is <{li.tag} id={li.attrs.get('id')!r}>")
        kids = imp.kids(li, in_sources=True)
        while kids and ((isinstance(kids[-1], str) and not kids[-1].strip()) or (isinstance(kids[-1], Out) and kids[-1].tag == "br")):
            kids.pop()  # the publisher line's break, where no note follows it
        items.append(Out("li", {"id": f"s{i}"}, kids))
    srcs = Out("section", {"class": "sources"}, [Out("h2", {}, [one_line(text(heads[0]))]), Out("ol", {}, items)])
    known = {f"#s{i}" for i in range(1, len(items) + 1)}

    def refs(n):
        if isinstance(n, Out):
            if n.tag == "a" and n.attrs.get("href", "").startswith("#") and n.attrs["href"] not in known:
                raise ValueError(f"{folder.name}: a note points at {n.attrs['href']}, which is not a source")
            for c in n.children:
                refs(c)
    for n in body:
        refs(n)

    # the inline pictures: placed now, so the word check below reads the article as it is written out;
    # their sizes are filled in once the files are made. A page that places its own pictures (PAGE
    # PICTURES) has them where it put them already; the folder then holds no inline* or pictures.txt.
    places, renamed = inline_pictures(folder)
    if imp.page_pictures:
        if places:
            raise ValueError(f"{folder.name}: the page places its own pictures and pictures.txt places more:"
                             " which are the article's is a decision")
        pictures = []
        for k, (src, img) in enumerate(imp.page_pictures, 1):
            img.attrs["src"] = f"pic-{k}.jpg"
            pictures.append((f"pic-{k}", page_file(folder, src), page_place(body, img), img))
    else:
        pictures = place_pictures(folder, body, places)
    no_closing_pictures(folder, body, pictures)
    lead_caption_text = one_line(text(lead_caption)) if lead_caption is not None else ""

    # word for word: what was read against what is written
    read = words(" ".join([text(h1), text(stand), text(meta), "".join(text(c, True) for c in body_nodes), text(made), text(caption) if caption is not None else "", text(lead_caption) if lead_caption is not None else "", text(sources, True)]))
    wrote = words(" ".join([title, standfirst, meta_line(category, page_date, minutes),"".join(out_text(c) for c in body), made_text, caption_text, lead_caption_text, out_text(srcs)]))
    if read != wrote:
        i = next((k for k, (a, b) in enumerate(zip(read, wrote)) if a != b), min(len(read), len(wrote)))
        raise ValueError(f"{folder.name}: the words differ at word {i}: read {read[max(0, i - 6):i + 6]}, wrote {wrote[max(0, i - 6):i + 6]}")
    # then every source set out one way, each checked word for word against itself as written
    for li in items:
        kids, dropped = one_source(li.children, f"{folder.name} source {li.attrs['id']}")
        check_source(f"{folder.name} source {li.attrs['id']}", li.children, kids, dropped)
        li.children = kids

    thumbs = [p for p in folder.iterdir() if p.is_file() and p.name.lower().startswith("tb")]
    if lead_src is not None:  # the page's own cover is the lead
        if thumbs:
            raise ValueError(f"{folder.name}: the page has its own cover and the folder {[p.name for p in thumbs]}:"
                             " which is the lead picture is a decision")
        lead = page_file(folder, lead_src)
    elif len(thumbs) != 1:
        raise ValueError(f"{folder.name}: expected one tb* picture, found {[p.name for p in thumbs]}")
    else:
        lead = thumbs[0]
    dest = out_root / f"{date.isoformat()}-{slug}"
    dest.mkdir(parents=True, exist_ok=True)
    w, h = write_pictures(lead, dest, "thumb")
    written = set()
    for stem, src, heading, img in pictures:
        pw, ph = write_pictures(src, dest, stem)
        img.attrs["width"], img.attrs["height"] = str(pw), str(ph)
        written |= {f"{stem}.jpg", f"{stem}-640.jpg"}
    for old in dest.glob("pic-*.jpg"):
        if old.name not in written:
            old.unlink()  # a picture an earlier run placed and this one does not

    blocks = [serialize(n) for n in body if not (isinstance(n, str) and not n.strip())]
    for n in body:
        if isinstance(n, str) and n.strip():
            raise ValueError(f"{folder.name}: loose words outside any paragraph: {n.strip()[:60]!r}")
    front = "\n".join([
        "---",
        f"title: {title}",
        f"category: {category}",
        f"date: {date.isoformat()}",
        f"standfirst: {standfirst}",
        f"readMinutes: {minutes}",
        f"made: {made_text}",
        *([f"stampCaption: {caption_text}"] if caption_text else []),
        "thumbnail: thumb.jpg",
        f"thumbnailWidth: {w}",
        f"thumbnailHeight: {h}",
        *([f"thumbnailAlt: {lead_alt}"] if lead_alt else []),
        *([f"thumbnailCaption: {lead_caption_text}"] if lead_caption_text else []),
        f"importedFrom: {folder.name}/{pages[0].name}",
        "---",
    ])
    (dest / "post.html").write_text(front + "\n" + "\n".join(blocks) + "\n" + serialize(srcs) + "\n", encoding="utf-8", newline="\n")
    return {"slug": slug, "dest": dest.name, "redated": redated, "words": len(read), "sources": len(items), "links": imp.links_mapped,
            "corrected": corrected, "renamed": renamed,
            "dropped": imp.dropped, "thumb": f"{w}x{h}", "from": lead.name,
            "pictures": [(stem, src.name, heading, f"{img.attrs['width']}x{img.attrs['height']}") for stem, src, heading, img in pictures]}


PICTURE_TYPES = {".jpg", ".jpeg", ".png", ".webp"}


def heading_key(s):
    """A heading as pictures.txt may write it: one line, curly or straight quotes alike."""
    return one_line(s).translate(str.maketrans({"“": '"', "”": '"', "‘": "'", "’": "'"}))


def inline_pictures(folder):
    """The folder's inline pictures and the heading each goes under, as its pictures.txt lists them; and the
    lines that name a picture by another extension than its file's ([(as written, the file)])."""
    found = sorted(p.name for p in folder.iterdir()
                   if p.is_file() and p.name.lower().startswith("inline") and p.suffix.lower() in PICTURE_TYPES)
    listing = folder / "pictures.txt"
    if not listing.exists():
        if found:
            raise ValueError(f"{folder.name}: inline pictures {found} but no pictures.txt saying where each goes")
        return [], []
    places, renamed = [], []
    for n, line in enumerate(listing.read_text(encoding="utf-8").splitlines(), 1):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        parts = [s.strip() for s in line.split("|")]
        # a third field, "after: <words>" (V, 2026-12-05: "put the last image after this line"), puts the
        # picture after the one block of that section whose words hold those words, instead of after its
        # first paragraph
        if len(parts) not in (2, 3) or (len(parts) == 3 and not re.match(r"after:\s*\S", parts[2])):
            raise ValueError(f"{folder.name}: pictures.txt line {n} is not 'picture file | section heading [| after: words]'")
        name, heading = parts[0], parts[1]
        after = re.sub(r"^after:\s*", "", parts[2]) if len(parts) == 3 else None
        src = folder / name
        if not src.is_file():
            # "inline5bestllm.jpeg" for inline5bestllm.webp (V, 2026-12-05): the one inline picture of that stem
            same = [f for f in found if Path(f).stem.lower() == Path(name).stem.lower()]
            if len(same) == 1:
                src = folder / same[0]
                renamed.append((name, same[0]))
        if not src.is_file() or src.suffix.lower() not in PICTURE_TYPES:
            raise ValueError(f"{folder.name}: pictures.txt line {n} names {name!r}, which is no picture in the folder")
        if any(src == p for p, _, _ in places):
            raise ValueError(f"{folder.name}: pictures.txt lists {name} twice")
        places.append((src, heading, after))
    unplaced = [f for f in found if f not in {p.name for p, _, _ in places}]
    if unplaced:
        raise ValueError(f"{folder.name}: inline pictures {unplaced} have no line in pictures.txt")
    return places, renamed


def place_pictures(folder, body, places):
    """Each picture after the first paragraph of its section (or its first block, if it has no paragraph), as
    <figure class="pic">; numbered in reading order. Returns [(stem, source file, where it stands, its <img>)]."""
    heads = {}
    for i, n in enumerate(body):
        if isinstance(n, Out) and n.tag == "h2":
            heads.setdefault(heading_key(out_text(n)), []).append(i)
    at = []
    for src, heading, after in places:
        found = heads.get(heading_key(heading), [])
        if len(found) != 1:
            raise ValueError(f"{folder.name}: pictures.txt puts {src.name} under {heading!r}, "
                             f"{'which is no heading' if not found else 'a heading the article has twice'}")
        if after:
            # after the one block of the section that holds those words (a list: after the whole list)
            end = next((k for k in range(found[0] + 1, len(body)) if isinstance(body[k], Out) and body[k].tag == "h2"), len(body))
            hits = [k for k in range(found[0] + 1, end)
                    if isinstance(body[k], Out) and heading_key(after) in heading_key(out_text(body[k]))]
            if len(hits) != 1:
                raise ValueError(f"{folder.name}: pictures.txt puts {src.name} after {after!r} in {heading!r}, "
                                 f"which {'no block there holds' if not hits else 'more than one block there holds'}")
            i = hits[0]
            if any(i == j for j, _, _ in at):
                raise ValueError(f"{folder.name}: two pictures after one block in the section {heading!r}")
            at.append((i, src, f"the <{body[i].tag}> holding {after[:40]!r}… in {heading!r}"))
            continue
        # A label (p.label) names the list under it; it is not a paragraph, and a picture never
        # stands between a label and its list (2026-12-04, the pre-launch article's checklist).
        def is_label(n):
            return n.tag == "p" and n.attrs.get("class") == "label"
        i = found[0] + 1
        while i < len(body) and not (isinstance(body[i], Out) and body[i].tag in ("p", "h2") and not is_label(body[i])):
            i += 1
        if i == len(body) or body[i].tag != "p":
            # a section with no paragraph (it is a list, 2026-12-04): the picture follows its first block,
            # and a label and the block it names count as one
            i = found[0] + 1
            while i < len(body) and not (isinstance(body[i], Out) and not is_label(body[i])):
                i += 1
            if i == len(body) or body[i].tag in ("h2", "hr"):
                raise ValueError(f"{folder.name}: the section {heading!r} has nothing for {src.name} to follow")
        if any(i == j for j, _, _ in at):
            raise ValueError(f"{folder.name}: two pictures in the section {heading!r}")
        # where it stands, as the run reports it
        at.append((i, src, f"{'the first paragraph' if body[i].tag == 'p' else 'the first block, a <' + body[i].tag + '>,'} of {heading!r}"))
    at.sort(key=lambda x: x[0])
    out = [(f"pic-{k}", src, heading, Out("img", {"src": f"pic-{k}.jpg", "width": "", "height": "", "alt": ""}))
           for k, (_, src, heading) in enumerate(at, 1)]
    for (i, _, _), (_, _, _, img) in reversed(list(zip(at, out))):  # from the end, so earlier places stay put
        body.insert(i + 1, Out("figure", {"class": "pic"}, [img]))
    return out


def no_closing_pictures(folder, body, pictures):
    """Nothing pictured in the last section, the closing list (V, 2026-12-05: "we do not need to put any
    images after we provide the end list to the reader"), however the pictures were placed."""
    heads = [i for i, n in enumerate(body) if isinstance(n, Out) and n.tag == "h2"]
    if not heads:
        return
    names = {id(img): src.name for _, src, _, img in pictures}
    late = [names.get(id(n.children[0]), "a picture") for n in body[heads[-1] + 1:]
            if isinstance(n, Out) and n.tag == "figure" and n.children]
    if late:
        raise ValueError(f"{folder.name}: {', '.join(late)} would stand in the last section, "
                         f"{out_text(body[heads[-1]]).strip()!r}: no picture goes in the closing list (V, 2026-12-05)")


def page_file(folder, src):
    """A picture the page names by a path inside its own folder (images/x.webp), as the file it is."""
    p = (folder / src).resolve()
    if re.match(r"[A-Za-z][A-Za-z0-9+.-]*:", src) or src.startswith(("/", "\\")) or folder.resolve() not in p.parents \
            or not p.is_file() or p.suffix.lower() not in PICTURE_TYPES:
        raise ValueError(f"{folder.name}: the page's picture {src!r} is not a picture file in its folder")
    return p


def page_place(body, img):
    """Where a page's own picture stands, as the run reports it."""
    i = next(k for k, n in enumerate(body) if isinstance(n, Out) and n.tag == "figure" and n.children and n.children[0] is img)
    head = [n for n in body[:i] if isinstance(n, Out) and n.tag == "h2"]
    after = next((n for n in body[i + 1:] if isinstance(n, Out)), None)
    where = f"{out_text(head[-1]).strip()!r}" if head else "the opening"
    closes = after is None or after.tag == "hr"
    return f"{'the last block' if closes else 'a block'} of {where}, where the page puts it"


def write_pictures(src, dest, stem):
    """<stem>.jpg at most 1600 px on its long side, and <stem>-640.jpg 640 px wide."""
    from PIL import Image  # Pillow: only this step needs it
    with Image.open(src) as im:
        im = im.convert("RGB")
        big = im.copy()
        big.thumbnail((1600, 1600), Image.LANCZOS)
        big.save(dest / f"{stem}.jpg", "JPEG", quality=82, optimize=True, progressive=True)
        small = im.resize((640, round(im.height * 640 / im.width)), Image.LANCZOS)
        small.save(dest / f"{stem}-640.jpg", "JPEG", quality=80, optimize=True, progressive=True)
        return big.width, big.height


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("folders", nargs="+", type=Path)
    ap.add_argument("--out", type=Path, default=Path(__file__).resolve().parents[2] / "content" / "blog" / "en")
    which = ap.add_mutually_exclusive_group()
    which.add_argument("--date-from-page", action="store_true",
                       help="where a folder's date and the page's dateline differ, serve the post on the page's date (said per post)")
    which.add_argument("--date-from-folder", action="store_true",
                       help="where a folder's date and the page's dateline differ, serve the post on the folder's date (said per post)")
    a = ap.parse_args()
    failed = 0
    corrections = load_corrections()
    rewritten = load_rewritten()
    for folder in a.folders:
        slug = re.sub(r"^\d{4}-\d{2}-\d{2}-", "", folder.name)
        if slug in rewritten:
            print(f"{folder.name}: not imported, rewritten in the repo ({rewritten[slug]})")
            continue
        try:
            r = import_post(folder.resolve(), a.out, artifact_map(folder.resolve().parent), a.date_from_page, a.date_from_folder, corrections)
            print(f"{r['dest']}: {r['words']} words, {r['sources']} sources, picture {r['from']} -> {r['thumb']}")
            if r["redated"]:
                print(f"    from {folder.name}: the folder says {r['redated'][0]}, the page {r['redated'][1]}; served on the {r['redated'][2]}'s date")
            for old, new in r["links"]:
                print(f"    link {old} -> {new}")
            for written, file in r["renamed"]:
                print(f"    pictures.txt says {written}: the folder's picture of that name is {file}")
            for why in r["corrected"]:
                print(f"    corrected (corrections.json): {why}")
            for stem, src, heading, size in r["pictures"]:
                print(f"    {stem}.jpg <- {src} ({size}), after {heading}")
            if r["dropped"]:
                print("    dropped: " + ", ".join(f"{k} x{v}" for k, v in sorted(r["dropped"].items())))
        except ValueError as e:
            failed += 1
            print(f"FAILED {e}", file=sys.stderr)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
