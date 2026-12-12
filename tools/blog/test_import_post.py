"""Tests for the Beuk Blog importer's pull-quote rule.

    python -I -X utf8 tools/blog/test_import_post.py

The blog's shape (V, 2026-12-06): lede, pull quote, body. The pull quote's two gold rules are the break into
the body, so a section break straight after it, before the first heading, is not kept. The Beuk editor flags
that break (shape.hr-after-pull)."""
import sys, unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import import_post as ip  # noqa: E402

Out = ip.Out


def pull():
    return Out("aside", {"class": "pull"}, [Out("p", {}, ["“A line.”"]), Out("cite", {}, ["Someone"])])


def tags(body):
    return [n.tag for n in body if isinstance(n, Out)]


class PullIsTheBreak(unittest.TestCase):

    def test_a_break_after_the_introductions_pull_quote_is_not_kept(self):
        body = [Out("p", {"class": "lede"}, ["Opening."]), "\n", pull(), "\n", Out("hr"), "\n", Out("h2", {}, ["First"])]
        self.assertEqual(tags(ip.pull_is_the_break(body)), ["p", "aside", "h2"])

    def test_a_break_after_a_pull_quote_later_in_the_article_stays(self):
        body = [Out("p"), Out("hr"), Out("h2", {}, ["First"]), Out("p"), pull(), Out("hr"), Out("h2", {}, ["Second"])]
        self.assertEqual(tags(ip.pull_is_the_break(body)), ["p", "hr", "h2", "p", "aside", "hr", "h2"])

    def test_a_break_with_no_pull_quote_before_it_stays(self):
        body = [Out("p"), "\n", Out("hr"), Out("h2", {}, ["First"])]
        self.assertEqual(tags(ip.pull_is_the_break(body)), ["p", "hr", "h2"])

    def test_an_aside_that_is_not_the_pull_quote_keeps_its_break(self):
        body = [Out("p"), Out("aside", {"class": "note"}), Out("hr"), Out("h2", {}, ["First"])]
        self.assertEqual(tags(ip.pull_is_the_break(body)), ["p", "aside", "hr", "h2"])


if __name__ == "__main__":
    unittest.main(verbosity=1)
