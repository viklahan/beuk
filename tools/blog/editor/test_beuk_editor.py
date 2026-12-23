"""Tests for the Beuk editor's source check: the faults the 2026-12-07 run on all 26 live articles found.

    python -I -X utf8 tools/blog/editor/test_beuk_editor.py

Each page is put in a throwaway cache folder first, so nothing here touches the network."""
import os, sys, tempfile, unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import beuk_editor as be  # noqa: E402

os.environ.pop("PLAYWRIGHT_CORE", None)   # no browser: a page not in the cache stays unread

FILLER = " ".join(f"word{i}" for i in range(200))   # a page needs 150 words to count as read


def article(paragraph, url="https://example.org/page"):
    return ("---\ntitle: t\n---\n" + paragraph + "\n"
            f'<section class="sources">\n<ol>\n<li id="s1">A page, <a href="{url}">link</a></li>\n</ol>\n</section>\n')


def run(paragraph, page_html, url="https://example.org/page"):
    with tempfile.TemporaryDirectory() as cache:
        be._store(url, page_html, cache, "fetch")
        return be.check_sources(article(paragraph, url), cache)


def checks(findings, name):
    return [f for f in findings if f["check"] == name]


class SoftHyphensAndLigatures(unittest.TestCase):
    """Butterick's pages put a soft hyphen in every long word; a PDF's text has fi and fl ligatures."""

    def test_a_quote_is_found_through_soft_hyphens(self):
        page = "<p>Typo&shy;graphy mat\u00adters be\u00adcause it helps con\u00adserve reader at\u00adten\u00adtion. " + FILLER + "</p>"
        p = '<p>Butterick says “Typography matters because it helps conserve reader attention.”<sup><a href="#s1">1</a></sup></p>'
        self.assertEqual(checks(run(p, page), "facts.source-quote"), [])

    def test_a_quote_is_found_through_ligatures(self):
        page = "<p>The \ufb01rst law of proof\u00adreading is \ufb02at. " + FILLER + "</p>"
        p = '<p>McPhee wrote “The first law of proofreading is flat.”<sup><a href="#s1">1</a></sup></p>'
        self.assertEqual(checks(run(p, page), "facts.source-quote"), [])

    def test_a_quote_that_is_not_there_is_still_flagged(self):
        page = "<p>Typo\u00adgraphy mat\u00adters a little. " + FILLER + "</p>"
        p = '<p>Butterick says “Typography matters because it helps conserve reader attention.”<sup><a href="#s1">1</a></sup></p>'
        self.assertEqual(len(checks(run(p, page), "facts.source-quote")), 1)


class DottedNumbers(unittest.TestCase):
    """A section or version number is one figure, never two halves: WCAG 1.4.8 is not "1.4" and "8"."""

    def test_a_dotted_number_is_one_figure(self):
        self.assertEqual(be.figures("WCAG 1.4.8 and 1.4.12, EPUBCheck 5.4.0 and EPUB 3.4."), ["1.4.8", "1.4.12", "5.4.0", "3.4"])

    def test_no_figure_is_cut_out_of_a_longer_token(self):
        self.assertEqual(be.figures("20p a card, the 20th century, a 1.5x zoom, Draft2Digital"), [])

    def test_plain_figures_are_unchanged(self):
        self.assertEqual(be.figures("$2.99, 1,000 copies, 45%, 4.5 to 1, £174.00 in 2026."), ["$2.99", "1,000", "45%", "4.5", "1", "£174.00"])

    def test_a_version_is_found_written_with_a_v(self):
        page = "<p>EPUBCheck v5.4.0 is the latest production-ready release. " + FILLER + "</p>"
        p = '<p>Its latest release, 5.4.0, checks every book.<sup><a href="#s1">1</a></sup></p>'
        self.assertEqual(checks(run(p, page), "facts.source-figure"), [])

    def test_a_wrong_version_is_still_flagged(self):
        page = "<p>EPUBCheck v5.4.0 is the latest production-ready release. " + FILLER + "</p>"
        p = '<p>Its latest release, 5.4.1, checks every book.<sup><a href="#s1">1</a></sup></p>'
        self.assertEqual([f["message"].split(" ")[0] for f in checks(run(p, page), "facts.source-figure")], ["5.4.1"])

    def test_a_version_on_its_page_is_found(self):
        page = "<p>Success Criterion 1.4.8 Visual Presentation. " + FILLER + "</p>"
        p = '<p>WCAG success criterion 1.4.8 asks for short lines.<sup><a href="#s1">1</a></sup></p>'
        self.assertEqual(checks(run(p, page), "facts.source-figure"), [])


class CitationsOfTwoSources(unittest.TestCase):
    """<sup><a href="#s21">21</a>,<a href="#s22">22</a></sup>: both sources cite the sentence, and the sentence ends."""

    def test_a_sentence_keeps_both_its_sources_and_ends(self):
        b = ('<p>W3C called it a candidate in October 2026.<sup><a href="#s21">21</a>,<a href="#s22">22</a></sup> '
             'As of December, Apple says so.<sup><a href="#s23">23</a></sup></p>')
        self.assertEqual(be.claims(b), [("W3C called it a candidate in October 2026.", {"s21", "s22"}),
                                        ("As of December, Apple says so.", {"s23"})])

    def test_the_citation_numbers_are_not_read_as_a_figure(self):
        b = ('<p>It was a candidate in October.<sup><a href="#s1">1</a>,<a href="#s2">2</a></sup> '
             'Then it moved.<sup><a href="#s1">1</a></sup></p>')
        self.assertTrue(all("1,2" not in s and "2 Then" not in s for s, _ in be.claims(b)))


class CodeBlocks(unittest.TestCase):
    """A code block (the desk's <pre><code>, V 2026-12-20) is code, not prose: no claim, quotation or statement."""

    BODY = ('<p>Set the face on the body. <sup><a href="#s1">1</a></sup></p>\n'
            '<pre><code>body {<br />  font-family: "Literata", Georgia, serif;<br />}</code></pre>\n'
            '<p>Then check it.</p>')

    def test_no_claim_or_quotation_is_read_from_code(self):
        self.assertEqual([s.strip() for s, _ in be.claims(self.BODY)], ["Set the face on the body.", "Then check it."])
        self.assertEqual(be.quotations(self.BODY), [])

    def test_no_statement_is_read_from_code(self):
        self.assertEqual(be.statements(self.BODY), ["Set the face on the body.", "Then check it."])

    def test_the_reading_text_leaves_code_out(self):
        self.assertNotIn("font-family", be.reading_text(self.BODY))


class V7PullQuotesAndLinks(unittest.TestCase):
    """The v7 prompt (V, 2026-12-07): a pull quote after the introduction and one per body section at most, none in
    the conclusion, never repeated; one Beuk line at most, after the introduction; no links in the article text."""

    BASE = (Path(__file__).resolve().parent / "calibration" / "base.post.html").read_text(encoding="utf-8")
    BODY = BASE.split("\n---\n", 1)[1]
    PULL = '<aside class="pull">\n<p>The selling can be passive. The building never is.</p>\n</aside>'

    def shape(self, body):
        return [f for f in be.check_shape({}, body, None, None) if f["check"] in ("shape.pull", "shape.beuk-line", "layout.link")]

    def heads(self):
        return [m for m in __import__("re").findall(r"<h2>[^\n]*</h2>\n<p>[^\n]*</p>\n", self.BODY)]

    def test_the_base_article_keeps_them(self):
        self.assertEqual(self.shape(self.BODY), [])

    def test_a_quote_with_its_name_in_each_section_passes(self):
        first = self.heads()[0]
        body = self.BODY.replace(first, first + '<aside class="pull">\n<p>“A line someone said.”</p>\n<p class="by">Someone</p>\n</aside>\n', 1)
        self.assertEqual(self.shape(body), [])

    def test_two_in_one_section_are_flagged(self):
        first = self.heads()[0]
        q = lambda w: f'<aside class="pull">\n<p>“{w}”</p>\n<cite>Someone</cite>\n</aside>\n'
        body = self.BODY.replace(first, first + q("One line.") + q("Another line."), 1)
        self.assertEqual([f["message"][:29] for f in self.shape(body)], ["more than one pull quote in “"])

    def test_one_in_the_conclusion_is_flagged(self):
        conclusion = next(h for h in self.heads() if h.startswith("<h2>So, is it passive?</h2>"))   # before the Freebie
        body = self.BODY.replace(conclusion, conclusion + '<aside class="pull">\n<p>“A line.”</p>\n<cite>Someone</cite>\n</aside>\n', 1)
        self.assertTrue(any("conclusion takes none" in f["message"] for f in self.shape(body)), self.shape(body))

    def test_a_repeat_and_a_second_beuk_line_are_flagged(self):
        first = self.heads()[0]
        found = self.shape(self.BODY.replace(first, first + self.PULL + "\n", 1))
        self.assertIn("the same pull quote twice: never repeated", [f["message"] for f in found])
        self.assertIn("2 Beuk lines (pull quotes that name no one); at most one", [f["message"] for f in found])

    def test_a_link_in_the_text_is_flagged_and_a_link_to_a_post_is_not(self):
        para = self.heads()[0].split("\n")[1]
        out = para.replace("</p>", ' <a href="https://example.org/x">here</a></p>')
        own = para.replace("</p>", ' <a href="/blog/arc-team">here</a></p>')
        self.assertEqual([f["check"] for f in self.shape(self.BODY.replace(para, out, 1))], ["layout.link"])
        self.assertEqual(self.shape(self.BODY.replace(para, own, 1)), [])


class FigureForms(unittest.TestCase):
    """The page may write a figure another way: £93 as £93.00, 145 percent as 145%."""

    def test_whole_pounds_are_found_written_with_pence(self):
        page = "<p>1 single ISBN £93.00 per ISBN. Block of 10 ISBNs £174.00. " + FILLER + "</p>"
        p = '<p>Nielsen charges £93 for one or £174 for ten.<sup><a href="#s1">1</a></sup></p>'
        self.assertEqual(checks(run(p, page), "facts.source-figure"), [])

    def test_a_wrong_price_is_still_flagged(self):
        page = "<p>1 single ISBN £93.00 per ISBN. " + FILLER + "</p>"
        p = '<p>Nielsen charges £94 for one.<sup><a href="#s1">1</a></sup></p>'
        self.assertEqual([f["message"].split(" ")[0] for f in checks(run(p, page), "facts.source-figure")], ["£94"])

    def test_percent_in_words_is_found_as_a_percent_sign(self):
        page = "<p>Line spacing should be 120–145% of the point size. " + FILLER + "</p>"
        p = '<p>Butterick gives 120 to 145 percent of the point size.<sup><a href="#s1">1</a></sup></p>'
        self.assertEqual(checks(run(p, page), "facts.source-figure"), [])

    def test_a_wrong_percent_in_words_is_still_flagged(self):
        page = "<p>Line spacing should be 120–145% of the point size. " + FILLER + "</p>"
        p = '<p>Butterick gives 120 to 146 per cent of the point size.<sup><a href="#s1">1</a></sup></p>'
        self.assertEqual([f["message"].split(" ")[0] for f in checks(run(p, page), "facts.source-figure")], ["146%"])


class ShortCachedPages(unittest.TestCase):
    """A kept copy is held to the same 150-word floor as a fresh fetch: a script shell is not a page read."""

    def test_a_short_kept_copy_is_not_read(self):
        url = "https://example.invalid/shell"   # .invalid never resolves, so the fresh fetch fails offline
        with tempfile.TemporaryDirectory() as cache:
            be._store(url, "<html><body><div id=app>Loading the knowledge base, please wait while it starts</div></body></html>", cache, "fetch")
            t, why = be.fetch_source(url, cache)
        self.assertIsNone(t)
        self.assertIn("only 9 words", why)

    def test_the_short_copy_is_reported_unread_by_the_check(self):
        url = "https://example.invalid/shell"
        p = '<p>The page says “can almost double the length of your document”.<sup><a href="#s1">1</a></sup></p>'
        f = run(p, "<html><body>Loading, please wait</body></html>", url)
        self.assertEqual([x["check"] for x in f], ["skipped.source", "skipped.sources"])
        self.assertIn("only 3 words", f[0]["message"])

    def test_a_japanese_page_is_counted_by_its_characters(self):
        """Japanese runs whole sentences together without spaces: 300 characters are a page, not one word."""
        with tempfile.TemporaryDirectory() as cache:
            be._store("https://example.invalid/ja", "<p>" + "電子書籍の市場は前年から伸びた。" * 20 + "</p>", cache, "fetch")
            t, why = be.fetch_source("https://example.invalid/ja", cache)
        self.assertIsNone(why)

    def test_a_full_kept_copy_is_read(self):
        with tempfile.TemporaryDirectory() as cache:
            be._store("https://example.invalid/full", "<p>" + FILLER + "</p>", cache, "fetch")
            t, why = be.fetch_source("https://example.invalid/full", cache)
        self.assertIsNone(why)
        self.assertEqual(len(t.split()), 200)


class OwnWords(unittest.TestCase):
    """The writer's own example in quotation marks is not on any page: the message says it may be the writer's."""

    def test_a_quote_on_no_page_says_it_may_be_the_writers_own_words(self):
        page = "<p>Beta readers report where they stopped reading. " + FILLER + "</p>"
        p = '<p>A useful question is “Why did Sam go back to the house?”, asked of one chapter.<sup><a href="#s1">1</a></sup></p>'
        [f] = checks(run(p, page), "facts.source-quote")
        self.assertIn("the article's own words", f["message"])


class QuotationsOfSeveralSentences(unittest.TestCase):
    """A quotation that runs over two sentences was never checked: the check read one sentence at a time, and no
    single sentence held both of its marks (found 2026-12-07 putting in the pull quotes, five of eighteen)."""

    PAGE = ("<p>Vincent Connare: I think people who don't like Comic Sans don't know anything about design. They don't "
            "understand that in design you have a brief. " + FILLER + "</p>")

    def test_a_quotation_of_two_sentences_on_its_page_is_found(self):
        p = ("<p>Connare put it plainly: “I think people who don’t like Comic Sans don’t know anything about design. "
             "They don’t understand that in design you have a brief.”<sup><a href=\"#s1\">1</a></sup></p>")
        self.assertEqual(checks(run(p, self.PAGE), "facts.source-quote"), [])

    def test_a_quotation_of_two_sentences_not_on_its_page_is_flagged(self):
        p = ("<p>Connare put it plainly: “I think people who don’t like Comic Sans don’t know anything about design. "
             "They don’t understand that in design you have a deadline.”<sup><a href=\"#s1\">1</a></sup></p>")
        [f] = checks(run(p, self.PAGE), "facts.source-quote")
        self.assertIn("you have a deadline", f["message"])

    def test_a_pull_quote_of_two_sentences_is_checked(self):
        p = ("<aside class=\"pull\">\n<p>“I think people who don’t like Comic Sans don’t know anything about type. "
             "They don’t understand that in design you have a brief.”</p>\n<cite>Vincent Connare, 2014</cite>\n</aside>")
        self.assertEqual(len(checks(run(p, self.PAGE), "facts.source-quote")), 1)


class QuotationInsideAQuotation(unittest.TestCase):
    """Quoted inside a quotation, the page's “free” becomes ‘free’: the marks change, the words do not."""

    PAGE = ("<p>System fonts are only “free” in the sense that you don’t have to pay extra for them. But they’re not "
            "“free” in the deeper sense of having minimal licensing restrictions. " + FILLER + "</p>")

    def test_the_inner_quotation_may_take_the_other_marks(self):
        p = ("<aside class=\"pull\">\n<p>“System fonts are only ‘free’ in the sense that you don’t have to pay extra for "
             "them. But they’re not ‘free’ in the deeper sense of having minimal licensing restrictions.”</p>\n"
             "<cite>Butterick’s Practical Typography</cite>\n</aside>")
        self.assertEqual(checks(run(p, self.PAGE), "facts.source-quote"), [])

    def test_a_changed_word_inside_is_still_flagged(self):
        p = ("<aside class=\"pull\">\n<p>“System fonts are only ‘free’ in the sense that you don’t have to pay anything "
             "for them.”</p>\n<cite>Butterick’s Practical Typography</cite>\n</aside>")
        self.assertEqual(len(checks(run(p, self.PAGE), "facts.source-quote")), 1)


if __name__ == "__main__":
    unittest.main(verbosity=1)
