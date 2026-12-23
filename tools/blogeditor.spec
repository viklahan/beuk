THE BLOG DESK: SPEC FOR V1

tools/blogeditor.spec. Written 2026-12-07 from the code on main at a25c1bfe, and it stands alone. If the
code and this file disagree, the code wins: say what you found, then correct this file. Line numbers are as
of a25c1bfe. "In the posts" counts the 26 published posts on that commit.


0. WHAT IT IS, AND WHAT IT MAY TOUCH

- A founders-only local tool for writing, previewing and publishing articles for beuk.studio/blog. It runs
  on a founder's machine and answers on 127.0.0.1 only. (start-local.ps1 answers on every address by
  default; the desk does not, because it writes files.)
- It lives in tools/blog/desk/. It adds nothing to studio/ or to the production routes (src/routes). It has
  no database, no login, and no write endpoint on the server.
- It writes only inside content/blog/en/ and, at publish, tests/blog.test.ts and
  tools/blog/corrections.json (D2).
- It never deploys, never merges and never pushes to rocket. Publish ends at an open pull request on
  GitHub (origin).
- Names:
  - "The desk" is this tool.
  - "The Beuk editor" stays the article checker, tools/blog/editor/beuk_editor.py.
  - "The importer" is tools/blog/import_post.py.
  On screen the desk is "Blog desk" (D8).
- Dependencies: none new without V's yes. What it uses is already here:
  - tsx (a devDependency), to load src/blog/*.ts;
  - prosemirror-model, prosemirror-state and prosemirror-view (root dependencies; prosemirror-transform and
    orderedmap come with them);
  - Python with Pillow, which the importer already needs, for pictures;
  - the PLAYWRIGHT_CORE and CHROMIUM seams, as beuk_editor.py and hemingway.mjs read them, for the PDF;
  - git and gh, for publish.
- Command: npm run desk, a package.json script "node --import tsx tools/blog/desk/desk.ts" (the way
  "engine" and "strings" run). It takes the first free port from 8095 up and prints the address. (The
  port is my call.)


1. THE STORED ARTICLE

1.1 The folder: content/blog/en/<YYYY-MM-DD>-<slug>/
- post.html: the front matter, then the article, then its sources.
- thumb.jpg and thumb-640.jpg: the lead picture.
- pic-<n>.jpg and pic-<n>-640.jpg: each picture inside the article.
- The folder name must match /^(\d{4}-\d{2}-\d{2})-([a-z0-9]+(?:-[a-z0-9]+)*)$/ (FOLDER in
  src/blog/content.ts). The date in the name must equal the front matter's date, or parsePost throws.
- Pictures are made by the importer's write_pictures():
  - Pillow converts to RGB.
  - <stem>.jpg: thumbnail((1600, 1600)), LANCZOS, JPEG quality 82, optimize, progressive.
  - <stem>-640.jpg: resized to 640 px wide (a narrower picture is enlarged), height rounded, quality 80,
    optimize, progressive.
  The desk calls that function; it does not write its own.

1.2 The file
- UTF-8, LF line ends, no BOM, and one "\n" at the end. All 26 posts are like this; I checked.
- The front matter, keys in this order:
    ---
    title: <one line>
    category: <one line>
    date: <YYYY-MM-DD>
    standfirst: <one line>
    readMinutes: <whole number>
    made: How this was made: <one line>
    stampCaption: <one line>              only when there is one
    thumbnail: thumb.jpg
    thumbnailWidth: <px>
    thumbnailHeight: <px>
    thumbnailAlt: <one line>              only when there is one
    thumbnailCaption: <one line>          only when there is one
    bodyFont: <a POST_FONTS family>       only when there is one; written by the desk
    headingFont: <a POST_FONTS family>    only when there is one; written by the desk
    importedFrom: <folder>/<page>.html    written by the importer; nothing in src reads it
    ---
- This is the importer's order. The 26 posts use five subsets of it.
- How the front matter is read (frontMatter() in src/weekly/content.ts):
  - each value is one line, split at the first ":" and trimmed;
  - a value of digits only becomes a number, and a value in [ ] becomes a list.
  So title, category, standfirst, made and the captions must never be digits only or wrapped in brackets;
  parsePost would refuse them.
- parsePost requires title, category, date, standfirst, readMinutes, made, thumbnail, thumbnailWidth and
  thumbnailHeight.
- Categories in use (13): Craft & Tools, Design, Formats & Files, Formatting, Getting started, Launch &
  marketing, Money, Production, Publishing, Selling, Tools, Typography, Writing.
- Read times in use: 5 to 9 minutes. The code has no formula for readMinutes: the writer sets it, and the
  desk shows the word count beside it.
- Every "made" line in the posts begins "How this was made: ".
- A desk article writes no importedFrom line; an imported article keeps the line as read.
- An article's own fonts (V, 2026-12-12): bodyFont and headingFont, each a family of src/blog/fonts.ts
  POST_FONTS (the 35 Beuk serves from /assets/fonts beside Literata; no font host is asked). The desk writes
  them from Article > Fonts; the blog's page sets them on <article class="post"> as --book and --post-head
  and links only the sheets they need. An article that names none is the page it was.
- After the front matter comes the body: each block of the article on a line of its own, the Sources
  section last, then the final "\n".

1.3 The line layout
These are the rules of the importer's serialize(). Every post is in this form, the two rewritten in the
repo included.
- Containers: ul, ol, table, thead, tbody, section, div, aside and blockquote (ROWS). A container that holds
  at least one block element (BLOCK: p h2 h3 hr ul ol li blockquote aside div table caption thead tbody tr
  section figure figcaption) is written in three parts:
  - its opening tag on a line of its own;
  - each child on a line of its own, with the whitespace between children dropped;
  - its closing tag on a line of its own.
  The rule applies at every depth: a list inside an example box is split the same way.
- Every other element is written on one line. So p, h2, h3, li, tr, caption, cite and figure are always one
  line each. A blockquote holding only words and a cite is one line; a blockquote holding a p is split.
- Empty elements: <hr />, <br />, <img … />.
- Text:
  - & < > are written as &amp; &lt; &gt;;
  - a no-break space is written as &nbsp;;
  - every other character is written as itself: curly quotes, dashes, £, ×.
- Attribute values go through Python's html.escape(quote=True): & < > " ' become &amp; &lt; &gt; &quot;
  &#x27;.
- Attribute order: class first, then the others as written. That gives img: src width height alt;
  a: href; li: id; ol: class, then start.
- The tests split the body on "\n": the picture placement test, the last-section test, and the count of
  ^<hr />$. So the layout is part of the contract, not a matter of style.
- Checked 2026-12-07: all 26 published posts come back byte-identical when parsed with import_post.parse()
  and written back with these rules.


2. THE BLOCK MAP

The 19 blocks the desk offers, in six groups, then the inline marks. Every markup sample below is a real
line from a post; "…" marks lines left out. Two blocks came after v1 (2026-12-20): the code block (14a) and
the picture pair (15a), so the palette now holds 20 (the pair is made from two pictures, not from the palette).

TEXT
1. Paragraph: <p>…</p>
   - One line. In the posts: 535.
2. Lede: <p class="lede">…</p>
   - One line. In the posts: 18.
   - VERIFIED: the class is stored in post.html. The renderer does not promote a first paragraph to a lede.
     blog.css draws its drop capital (p.lede::first-letter).
   - Each of the 18 is its article's first block. The other 8 posts open on a plain paragraph (5), a
     heading (2) or a break (1).
   - The desk offers Lede for the first block only.
3. Heading: <h2>…</h2>
   - One line. In the posts: 177.
   - A section is an h2 and everything up to the next h2. The sections list on the left is these.
4. Sub-heading: <h3>…</h3>
   - One line. In the posts: 25.
   - A number stays in the words: <h3>1. A cover built too small, then stretched to fit</h3>
5. Label: <p class="label">…</p>
   - One line. In the posts: 5 on their own, 8 inside example boxes.
   - A label names the list or box under it. To the tests it is never a paragraph, and a picture never
     stands between a label and its list.

QUOTES
6. Pull quote:
     <aside class="pull">
     <p>“I think people who don’t like Comic Sans don’t know anything about design. They don’t understand that in design you have a brief.”</p>
     <cite>Vincent Connare, 2014</cite>
     </aside>
   - The cite is optional (20 of the 26 have one), and it may hold a note mark.
   - Any number per article, or none (V, 2026-12-12; it was exactly one). A new one starts empty.
   - It goes after the lede, before the first heading: the blog's shape is lede, pull quote, body.
   - No break right after it there. The importer drops one (pull_is_the_break), the Beuk editor flags one
     (shape.hr-after-pull), and the pull quote's own rules serve as the break.
   - Where it quotes a page, that page is among the sources. The 18 in the test's PULLS table are checked.
7. Quote: two forms.
   - With words and a cite, it is one line (8 in the posts):
       <blockquote>“You cannot distribute your book digitally anywhere else, including on your website, blogs, etc.”<cite>Amazon KDP Select</cite></blockquote>
   - With paragraphs, it is split (1 in the posts):
       <blockquote>
       <p>…</p>
       </blockquote>
   - A new quote is written in the one-line form, with or without its cite. Either form is kept as read.
8. Excerpt:
     <blockquote class="excerpt">
     <p>…</p>
     </blockquote>
   - A passage given word for word, such as an image prompt. In the posts: 2.
Featured quote (V, 2026-12-07; left unnumbered so the numbers above and below keep their meaning):
     <blockquote class="featured">“…”<cite>…</cite></blockquote>
   - A quote in the pull quote's look: blog.css sets it between the same gold lines, centred, in the same
     Literata italic. An article may hold as many as it likes, as it may pull quotes (V, 2026-12-12).
   - The one-line form only, with or without its cite, as a new quote is written. In the posts: 0 (new).
   - Not in the closing card: there it would be dark teal on the dark card.

LISTS
Each li is one line. No li in the posts holds a list or a paragraph, so the desk offers no nesting.
9.  Bullet list: <ul>, one <li>…</li> a line, </ul>. In the posts: 19.
10. Numbered list: <ol> … </ol>. In the posts: 7, 3 of them with start.
    - <ol start="5"> carries a count across a heading. start is a number from 1 to 9999 (the importer's
      rule).
11. Check list: <ul class="check"> … </ul>. In the posts: 27.
12. Numbered checks: <ol class="check"> … </ol>. In the posts: 1.

BOXES AND DATA
13. Example box:
      <div class="example">
      <p class="label">Worked example (hypothetical)</p>
      <p>A £3.99 e-book with a 2 MB file, sold on Amazon.co.uk on the 70% option.</p>
      <ol>
      <li>Delivery cost: 2 × £0.10 = £0.20.</li>
      <li>E-books are zero-rated for UK VAT, so no VAT comes off the list price.<sup><a href="#s20">20</a></sup></li>
      <li>Royalty: 0.70 × (£3.99 − £0.20) = 0.70 × £3.79 = £2.65.</li>
      </ol>
      </div>
    - It holds a label, paragraphs and lists.
    - In the posts: 9.
      - Label, paragraph, list: 3.
      - Label, paragraph: 3.
      - Label, two paragraphs: 2.
      - Two paragraphs: 1.
14. Table:
      <div class="tablewrap">
      <table>
      <thead>
      <tr><th>Font</th><th>Made by</th><th>Worth a look for</th><th>Reserved name</th></tr>
      </thead>
      <tbody>
      <tr class="grp"><td colspan="4">Serifs for long reading</td></tr>
      <tr><td>Literata</td><td>TypeTogether</td><td>Novels on any screen; first made for Google Play Books</td><td>None</td></tr>
      …
      </tbody>
      </table>
      </div>
    - The caption is optional: 5 of the 15 tables have one. It is the line right after <table>, as in
      ebook-mistakes-writers-make:
        <caption>Cover sizes, as of December 2026</caption>
        <thead>
        <tr><th scope="col">Store</th><th scope="col">Smallest</th><th scope="col">Build at</th></tr>
    - A group row is tr.grp, with one td spanning the table.
    - Allowed: th scope; colspan and rowspan on th and td. No post uses rowspan.
    - In the posts: 13 wrapped, and 2 bare <table> with no tablewrap (reader-friendly-margins-line-lengths,
      what-ai-means-for-independent-authors).
    - A new table is always wrapped. A bare one is kept bare (D9).
14a. Code block (V, 2026-12-20: "Build it", after the code-and-pairs preview). No post holds one yet:
      <pre><code>body {<br />  font-family: "Literata", Georgia, serif;<br />}</code></pre>
    - One line, as every block: each line of the code its words, a <br /> between lines. No mark, no attribute.
      Spaces are kept; &lt; &gt; &amp; as the serializer writes them.
    - blog.css (.post-body pre) sets it in IBM Plex Mono on the site's pale green, left aligned, never
      hyphenated; a long line scrolls sideways. Not in the closing card.
    - Any other <pre> is kept locked. beuk_editor.py reads no claim, quotation or statement from it.

PICTURES AND BREAKS
15. Picture:
      <figure class="pic"><img src="pic-1.jpg" width="1600" height="1600" alt="Watercolour brush strokes of different lengths in indigo, ochre and rust on cream paper" /><figcaption>In CSS, 66ch does not give you 66 characters.</figcaption></figure>
    - One line, in exactly the form INLINE_PICTURE in src/blog/content.ts matches; the content check refuses
      any other.
    - The figcaption is optional. It holds no newline, figure, figcaption or img.
    - pic-<n>.jpg and pic-<n>-640.jpg stand beside post.html. width and height are the big file's.
    - alt="" marks an illustration.
    - Pictures are numbered pic-1, pic-2, … in reading order, as the importer numbers them. The desk renames
      the files when a picture moves (my call).
    - In the posts: 135, of which 35 have a caption.
15a. Picture pair (V, 2026-12-20). No post holds one yet:
      <figure class="pic pair"><img src="pic-3.jpg" width="1600" height="1600" alt="" /><img src="pic-4.jpg" width="1600" height="1600" alt="" /><figcaption>Both, side by side.</figcaption></figure>
    - One line, in exactly the form PICTURE_PAIR in src/blog/content.ts matches. Each img as in 15; one
      optional figcaption, under both.
    - The blog counts its two pictures as two (picturesIn): the caption goes with the first, the second has
      none, so the captions table holds the caption once.
    - Made in the desk from a picture and the picture right after it ("Pair with the next picture"); a second
      picture with its own caption is refused, never dropped. "Make them two pictures again" splits it, the
      caption going with the first.
    - The renderer serves each picture at half the column (sizes 324px, its 640 px copy); blog.css sets the
      two side by side at one height (object-fit: cover), stacked below 560 px.
16. Section break: <hr />
    - The renderer draws each one as the Beuk mark between rules (div.brk). In the posts: 158.

ENDING
17. Closing card. Not a stored block.
    - The renderer's withCloser() wraps the article's LAST h2 section, from its heading to the end, in
      <section class="closer">.
    - "Make this the closing section" moves that section to the end.
    - An article with no h2 has no card, and the tests require one.
18. Sources:
      <section class="sources">
      <h2>Sources</h2>
      <ol>
      <li id="s1">…</li>
      <li id="s2"><span class="src-title"><a href="https://openfontlicense.org/ofl-faq/">“OFL-FAQ”, version 1.1-update8 (November 2026)</a></span><br /><span class="src-pub">SIL International · openfontlicense.org</span><br /><span class="src-note">Supports embedding in full or as a subset (1.11, 1.12), the document’s licence being unchanged (1.13), fonts in compressed folders being “similar to bundling” and keeping their licensing (1.15), the e-book answer (1.16) and subsetting web fonts as modification (2.6).</span></li>
      …
      </ol>
      </section>
    - Always last, with exactly this heading and one ol. The renderer folds the list into "Sources (n)" by
      that exact match.
    - The li ids run s1, s2, … in order.
    - Each li holds the title span; then, if there is one, <br /> and the publisher span; then, if there is
      one, <br /> and the note span. The tests check this.
    - A linked title needs a publisher line that ends in the link's site name ("· openfontlicense.org"),
      named once. No address is printed as a link's words. The tests check both.
    - <br /> appears nowhere else in the posts.

INLINE
- Allowed: b strong i em code small sup sub br a span (BODY_TAGS).
- In the posts: b 78, strong 46, i 72, em 17, code 39. small and sub never appear. br appears only in the
  sources, and sup only in note marks.
- Bold writes <strong> and italic writes <em> (my call: the closers' bold hooks are <strong>). b and i are
  kept as read.
- Link: <a href="…">, with href only.
  - A /blog/<slug> link must be a post.
  - No claude.ai link, and no javascript: link.
- Note marks: there are three stored forms. The renderer strips all three (withoutNoteMarks), and the desk
  keeps each as read:
    <sup><a href="#s4">4</a></sup>          551 in the posts
    <a href="#s4"><sup>[4]</sup></a>        141
    <sup><a href="#s4">[4]</a></sup>         36
  Several marks may share one sup, as in <sup><a href="#s5">5</a>,<a href="#s3">3</a></sup>, or stand side by
  side.
  - "Cite a source" writes the first form, one mark per source, side by side.
  - A mark holds only its number (the tests check this), and its #s<n> must exist.
  - Reordering the sources renumbers their ids and every mark that points at them, in the article and in
    the pull quote's cite.
- Anything outside this map, including any attribute the desk does not know, is kept byte for byte. It is
  shown locked and never rewritten.


3. THE ARTICLE RULES

These are checked on every save and shown to the writer. Publish refuses an article that breaks one. Each
rule is held by tests/blog.test.ts ("test") or by checkBlogContent in src/blog/content.ts ("check").

The five rules in the job:
a. Pull quotes: any number, or none (V, 2026-12-12). Counted on the review screen, never failed.
b. At least 10 sources. (test)
c. At least one h2, and the last section, the closing card, holds a list, ul or ol. (tests: one closer
   card; every closer is a list)
d. No picture in the last section. (test; the importer refuses one too)
e. The line layout is exactly as in 1.3. (the tests split the body on newlines)

The rules the job did not list:
f. The Sources section is exactly as block 18. Every #s<n> mark points at a source, and each mark holds
   only its number. (check, test)
g. Each source is set out one way: a title, then a publisher line, then a note. A linked title has a
   publisher line ending in its site's name, named once. No address is printed as a link's words. (test)
h. Only whitelisted tags, classes and attributes (BODY_TAGS, BODY_CLASSES, BODY_ATTRS); every tag closed.
   None of these: an on*= handler, an <!-- comment -->, a javascript: link, a claude.ai link. (check)
i. No <img>, <style>, <script> or Google Fonts outside the one picture form. Each picture has its file and
   its 640 copy, and no picture is placed twice. (check, test)
j. A lead picture: thumb.jpg and thumb-640.jpg, never taller than wide. No lead picture has been portrait
   since 2026-12-04. (check, test)
k. Alt text goes by article. Either:
   - every picture, the lead included, is an illustration (alt empty, no caption); or
   - every picture has alt text over 20 characters, and the article joins the CAPTIONED table. A caption
     never repeats its picture's alt text.
   (test) So "illustration, leave alt empty" is a choice for the whole article, not for one picture,
   unless the test changes (D5).
l. Each picture inside the article stands where the placement test can name it: right after a paragraph or
   a list of its section. Never right after a heading, a table, a quote, a box or another picture. (test;
   see 5.3)
m. Every /blog/ link is a post. (check)
n. The front matter is as in 1.2, and the date is the folder's. A bodyFont or headingFont outside POST_FONTS
   fails. (parsePost)
o. A new article's date is a day on the calendar; it is the date set in the editor. (desk; see D1)

The v7 prompt's sourcing rules (V, 2026-12-07; the Beuk editor prompt v7, sections 2 and 6), in
src/blog/sourcing.ts. (p is left for the 3D tour of an Anatomy article.)
q. No link in the article text: a source goes in the Sources list at the end, and the text names it ("All
   sources go in the end - no links on the article text"). A link to one of beuk.studio's own pages (/blog/…,
   or any address starting with /) is no source, and m checks it; a note mark is the Sources list's own, and
   the blog hides it from the reader (render.ts, withoutNoteMarks). (test)
r. At most one Beuk line: a pull quote with no <cite> under it is our own ("Keep 1 beuk quote per article").
   (test)
s. No pull quote twice. (test)
t. No two sources share a link (v7, section 6). (test)

The Beuk editor's v7 shape findings (beuk_editor.py, check_shape): a pull quote after the introduction and at
most one in each body section, none in the conclusion, never repeated; one Beuk line at most, after the
introduction; no link in the article text. A section with no pull quote is not flagged, since an article may
hold any number (a, V, 2026-12-12).

The Beuk editor's findings are a separate list: shown for a person to read, never blocking.


4. DRAFTS

- A draft is content/blog/en/_draft-<slug>/, with the same files as a post.
- The loader skips folders whose names start with "_" or "." (loadBlogContent). So a draft is never served
  and never counted by the tests.
- A draft's front matter carries its planned date. The preview parses it with
  parsePost(source, file, "<date>-<slug>", draftDir), so content.ts needs no change.
- New article: the desk makes the folder and a post.html of empty blocks in the blog's shape: lede, pull
  quote, three sections, a closing section with a list, and an empty Sources section. It writes no words.
- Import a published post: copies the whole folder (post.html, the thumbs, the pics) into
  _draft-<slug>. The live folder is untouched. There is one draft per slug; importing again asks before it
  replaces the draft.
- Autosave writes post.html in the draft (slice 2).
- Drafts are never committed: .gitignore ignores content/blog/en/_draft-*/ (D4).


5. PUBLISH

The review screen (slice 3) shows each step's real result. "Open pull request" runs the steps in order and
stops at the first failure.

5.1 Where it runs
- In a fresh git worktree of origin/main, in a temp folder, on a new branch blog/<slug>.
- The founder's own checkout is never switched (D3).
- It pushes to origin only, never to rocket.

5.2 What it writes
- A new article: the draft is copied in as content/blog/en/<date>-<slug>/ (post.html, thumb.jpg,
  thumb-640.jpg, each pic).
- An edited published article: its folder's files are replaced by the draft's, with the same date and
  slug. Changing the address is not offered: a moved address needs MOVED_POSTS in src/blog/content.ts,
  which is outside the write set.
- tools/blog/corrections.json, for an edited article only (D2): the slug joins "_rewritten", with the
  reason "edited in the blog desk, <date>", so the importer leaves it alone from then on. Its live
  corrections, if it has any, move under "_absorbed". The test's list of rewritten posts (line 786)
  and its count of corrected posts (line 782) change with it.
- tests/blog.test.ts: I read it end to end. These are all the places a post has to be entered:
  1. SLUGS_NEWEST_FIRST (line 23): the slug in its place, newest first; two posts on one day go by slug.
  2. The one-a-day dates (lines 38-41): day(k) counts back from 6 December 2026, and day(25) is
     2026-11-11. See D1.
  3. The test's name, "the twenty-six articles" (line 33).
  4. The stamp captions (lines 78-95): every post, with its stampCaption or null.
  5. The price-note list (lines 126-129): the slug in its place, if quotesPrices() finds a price in the
     article.
  6. PLACED (lines 216-411), if the article has pictures: each [file, width, height, heading], in reading
     order. AFTER_LINE (lines 435-440) or AFTER_LIST (lines 430-431) where 5.3 says so.
  7. CAPTIONED (lines 491-549), if its pictures have alt text: the lead's caption and every caption, word
     for word.
  8. The newest tile (line 681): the line that names the-most-overused-book-fonts names the new newest
     slug.
  9. The note-mark count (line 933, 728 today): the article's marks are added (for an edit, its old marks
     are taken off first), with a dated comment, as the others have.
- Not touched: PULLS (the 18 approved pull quotes),
  and the tables of corrections.json.

5.3 Picture placement, as the test reads it
Each picture must be in one of these places:
- right after its section's first paragraph: no entry needed;
- right after another paragraph of its section: an AFTER_LINE entry, holding words only that paragraph
  holds;
- right after a list: an AFTER_LINE entry holding the whole words of one of its li. If the section opens
  with that list, with no paragraph before it, the heading goes in AFTER_LIST instead.
The desk writes the entry. A picture none of these can name stops the publish. PAGE_PLACED and
PAGE_BEFORE belong to the pages that placed their own pictures; the desk does not write them.

5.4 The checks, run in order in the worktree
1. checkBlogContent and checkMovedPosts over the loaded content: both must return [].
2. node --import tsx --test tests/blog.test.ts must pass. This is one file, so the bench rule for the whole
   suite does not apply.
3. python -I -X utf8 tools/blog/editor/beuk_editor.py <post.html> --json <out>, with:
   - --previous-closer "<the newest post's closing heading>";
   - --sources;
   - --original <the live post.html>, for an edit only.
   - Its findings are shown grouped by check, each with "open in editor". They never block.
   - Not --hemingway: that sends the text to hemingwayapp.com, and an unpublished article stays on this
     machine. V may turn it on.
   - With no --original, the facts checks report skipped.facts. With no page readable, the sources checks
     report skipped.sources. Both are shown as skipped, never as passed.
   - LANGUAGETOOL_URL, WRITE_GOOD and PLAYWRIGHT_CORE are read as the checker already reads them.

5.5 The pull request
- Commit only the files 5.2 names.
- Push blog/<slug> to origin.
- gh pr create, with the title "Blog: <title>". The description lists the files, each check's result, and
  the Beuk editor's findings by check.
- It ends there: never a merge, never a deploy.

5.6 Afterwards
- The draft stays, marked "in pull request #<n>".
- Once that pull request is merged and the dated folder is on main, the desk offers to remove the draft. A
  person clicks; nothing is deleted on its own.


6. PREVIEW AND PDF

Preview
- The page is what renderBlogPost(config, blog, post) returns, styled by blog.css as the site serves it.
  Both are used unchanged, with one exception. On a draft's page, the addresses of the draft's own
  pictures (/blog/<slug>/…) point at the draft's folder (/draft/<slug>/…), so a draft and its published
  post can be shown side by side.
- The desk serves the files that page asks for, read-only from the repo:
  - /site/* from client/site/;
  - /assets/* from client/assets/: the fonts, and the two icons the page links (apple-touch-icon.png,
    icon-192.png). Slice 1 found the icons; this line had named the fonts only;
  - /blog/<slug>/<file> from the published post's folder, and /draft/<slug>/<file> from the draft's (the
    exception above).
- The site's other links (Features, Help, …) are not on the desk: inside the frame they open the desk's
  "not on the desk" page.
- The older and newer links come from the published posts, with the draft placed at its date.
- config: the renderer reads only appBaseUrl (the canonical address and og:image). The desk passes its own
  address.
- Desktop / Phone: the page in a frame 1280 px or 390 px wide. blog.css changes at 700/701 px, and 390 px is
  the width the look guard checks.
- The "not published yet" bar is drawn by the desk around the frame, never inside the page.

PDF (slice 3)
- Chromium, through PLAYWRIGHT_CORE (with CHROMIUM for the executable), prints the preview page with
  page.pdf, on A4 or US Letter.
- blog.css has no print rules; there are none on main. So the options come from a stylesheet of the desk's
  own, added to the printed copy only:
  - pictures, on or off;
  - the sources, as the full list (details open) or as one line;
  - the "How this was made" line, on or off;
  - page numbers, through Chromium's footer.
- The PDF is for our own checking only. It is never published and never committed.


7. ACCEPTANCE: THE ROUND TRIP

- In the test suite (slice 1), in a new test file. For every published post: read post.html, parse it into
  the desk's blocks, change nothing, write it back. The result must be byte-identical, front matter
  included.
- Two more checks in the same file:
  - every block type in the map appears in a post or a fixture, so every path of the writer runs;
  - a locked block comes back byte for byte.
- On every save (slice 2), the blocks the writer did not touch are compared with their bytes as read.
- Baseline: 26 of 26 come back byte-identical through the importer's own parser and serializer
  (2026-12-07). If a post cannot round-trip through the desk, slice 1 stops and says which and why.


8. NOT IN V1

- Any restyle. (Code blocks and picture pairs came after v1: 14a and 15a, with their changes to blog.css,
  BODY_TAGS (pre), BODY_CLASSES (figure pair) and the renderer, V 2026-12-20.)
- Any other change to blog.css, to BODY_TAGS, BODY_CLASSES or BODY_ATTRS, or to the renderer.
- Nested lists.
- Changing a published post's address, or deleting a published post.
- Other languages: BLOG_LANGS is ['en'].

LATER: THE RELAUNCH (V, 2026-12-07)
"At some point we will start off - from 0 when we launch and use the same articles but with updated
information/data before." Not built in v1, and nothing in v1 may block it:
- updating an article's data is import, then edit, then publish (D2 keeps the importer from undoing it);
- starting from 0 touches everything that holds today's history at once: the one-a-day dates, the
  note-mark count, the per-post tables and MOVED_POSTS.
What "from 0" means for dates, addresses and the old redirects is for V to say when it comes.


9. DECISIONS

V, 2026-12-07: "go with your recommendations on all nine". Each is settled as recommended below, except
D6: I had made no recommendation there, so it is still open and comes back to V before slice 2.

D1. One a day.
    The test asserts, by formula, that the posts stand one a day back from 6 December 2026. A new post
    keeps that only if it is dated the day after the newest.
    (a) The desk dates a new article the day after the newest post and moves the formula's anchor, so one
        a day stays a rule.
    (b) Publish replaces the formula with the list of dates: any date, and two posts on one day go by
        address.
    I recommend (a) while the blog posts daily.
    DECIDED: (a). Then V, 2026-12-07: "can we have a 'Published Date' textbox on the editor where I can
    change the dates". Now (b): a new article goes out on the published date set in the editor. The
    formula stays while each new article is the day after the newest; the first that is not turns it into
    the list of dates, which takes each new article in its place from then on. A published article keeps
    its date (its box is read-only). The blog shows an article once it is merged and deployed, whatever
    its date: it does not hold one back until its day.

D2. Edits to published posts, and re-imports.
    24 of the 26 posts are not on the importer's skip list. Re-importing one from the writer's folder
    rewrites its post.html, and would undo a desk edit without a word. The code's guard is the "_rewritten" list in
    corrections.json: the importer skips those slugs, their corrections move to "_absorbed", and the test
    pins the list (line 786).
    (a) Publish adds an edited post to _rewritten. corrections.json joins the write set, and the test's
        list and correction count change with it.
    (b) The desk does not publish edits to imported posts in v1. Import stays, for preview and PDF.
    I recommend (a).
    DECIDED: (a).

D3. Where publish runs.
    (a) In a separate worktree in a temp folder, as in 5.1. Your checkout, and whatever is open in it, is
        never switched.
    (b) In your checkout: switch to a new branch, commit, switch back.
    I recommend (a).
    DECIDED: (a).

D4. Drafts in a public repo.
    _draft-* folders are untracked, but a "git add -A" would put unpublished writing on GitHub. Should
    .gitignore get content/blog/en/_draft-*/? That is one line outside the write set, added in slice 1.
    I recommend yes.
    DECIDED: yes, in slice 1.

D5. Alt text by article (rule k).
    Keep the test as it is, or change it so an article may mix described pictures and illustrations?
    I recommend keeping it.
    DECIDED: kept.

D6. Slice 2's dependencies.
    Undo and the keyboard shortcuts need prosemirror-history, prosemirror-commands and prosemirror-keymap.
    None of the three is installed at the root. studio/ has its own, and the desk may not touch studio/.
    Either add those three to the root, or build undo and the keys on model, state and view alone.
    OPEN: no recommendation was made; one comes to V before slice 2.

D7. The outline's "4 lines per post" and "the five from the smoke tests".
    I found no code that either phrase names. I read them as the rules the tests enforce (section 3, the
    five and ten more) and the line layout in 1.3. Correct me if you meant something else.
    DECIDED: read as above.

D8. The name on the screen.
    "Blog desk" (recommended: "Beuk editor" is taken by the checker) or "Beuk Blog Editor".
    DECIDED: "Blog desk".

D9. The two bare tables.
    They are left as they are, for the round trip. Wrapping them is a look change, for another PR if you
    want it.
    DECIDED: left as they are.

D10. Drops in the desk, or a tool of their own.
    V asked whether the Bodega's upload screen should be part of this desk or separate.
    DECIDED (V, 2026-12-15): part of this desk. Section 10.


10. BODEGA DROPS

The desk also writes the Bodega's drops (src/drops/content.ts reads them; PR 281 added the Bodega). Same
desk, same rules from section 0: it runs on this machine, it never deploys, never merges, never pushes to
rocket, and nothing new is installed.

10.1 Choosing the type
The articles list and the drops list (/drops) have a switch at the top: Blog posts, Bodega drops. New has a
type picker, "Blog post" or "Bodega drop", that swaps the form below it without script (CSS :has). A blog
post keeps every rule in section 3; a drop is held to its own format, not to the word count or the sources.

10.2 The stored drop
content/drops/en/<NNN>/drop.md, with its picture and download beside it, exactly as src/drops/content.ts
reads them: front matter number, kind (prompt | giveaway), title, deck, date, button, and optionally closes,
picture + pictureAlt, file and small (the last two for a giveaway only); then ## The drop, ## Take part (one
to three numbered steps) and an optional ## Craft note. Also optional (V, 2026-12-15): twist and reward, each
one key from DROP_TWISTS and DROP_REWARDS, shown on the page; and aiMade, the AI tool that made the picture or
download. An AI-made drop is labelled "Made with AI (<tool>)", needs marksChecked: yes (every picture opened
at full size, none with a visible mark), has "made-with-ai" in its download's name, and never calls itself
exclusive, original art, yours alone or one of a kind. The form has a field for each, and nothing more.
The desk adds two rules the Bodega does not: every drop has a picture (V, 2026-12-15), and a twist comes
once in ten drops (the drops plan's rotation rule). Setting aiMade renames the download to say so.

10.3 Drafts
A new drop takes the next number and lives in content/drops/en/_draft-NNN until it is published. The Bodega
reads only three-digit folders, so it never shows a draft; .gitignore and .dockerignore keep drafts out of
git and the image. The desk runs drops only when its root is a checkout's content/blog/en, or when it is
started with drops: a content folder on its own has no drops beside it to write into.
Saving: the form posts as multipart, with the run's token, from the desk's own origin. An upload's name is
made safe; a picture is .jpg, .png or .webp, a download one of the Bodega's DOWNLOAD_TYPES, each up to 25 MB.
A new file replaces the one the drop named. Turning a giveaway into a prompt removes its download and small
print. The checks panel shows what parseDrop and checkDropsContent say about the draft among the published
drops (numbers without gaps, dates in order, named files present), and that its number is not taken.

10.4 Preview
/drops/preview/N frames the draft as the Bodega will serve it on its day (noon UTC on its date), among the
published drops. Its files come from the draft's folder, and only the picture and download that drop.md
names. There is no PDF for a drop.

10.5 Publish
As for an article (section 5), in a worktree of origin/main: copy drop.md and the files it names to
content/drops/en/NNN (refused if main has NNN already), run checkDropsContent and tests/drops.test.ts,
commit that folder alone on branch bodega/NNN, push it, and open the pull request "Bodega: Drop No. N,
Title". V merges and deploys. The draft is removed only on a click, and only once main has the drop.
