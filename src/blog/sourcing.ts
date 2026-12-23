/**
 * The v7 sourcing rules (the Beuk editor prompt v7, sections 2 and 6), as the blog's files can show them:
 *
 *   q. No link in the article text: the sources sit in the list at the end, and the text names them (V,
 *      2026-12-07: "All sources go in the end - no links on the article text"). A link to one of beuk.studio's own
 *      pages (/blog/…, any address starting with /) is no source and stays, as rule m checks it; a citation mark
 *      (#s<n>) is the Sources list's own.
 *   r. At most one Beuk line: a pull quote that names no one under it (no <cite>) is our own (V, 2026-12-07: "Keep 1
 *      beuk quote per article").
 *   s. No pull quote twice (v7: "one pull quote per section, never repeated").
 *   t. No two sources share a link (v7, section 6: "Two sources never share a link").
 *
 * Each is a sentence about what is wrong; none means the article keeps the rule. tools/blog/desk/rules.ts shows them
 * on every save, and tests/blog.test.ts holds every published post to them.
 */

const plain = (h: string) =>
  h.replace(/<sup\b[\s\S]*?<\/sup>/g, '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

/** A pull quote's words in quotation marks, unless it carries its own. */
const quoted = (w: string) => (/^[“"‘]/.test(w) ? w : `“${w}”`);

const host = (href: string) => href.replace(/^https?:\/\//, '').split(/[/?#]/)[0];

/** The pull quotes of an article's text: each one's words and the name under it ('' for none). */
export function pullQuotes(article: string): { words: string; by: string }[] {
  return [...article.matchAll(/<aside class="pull">([\s\S]*?)<\/aside>/g)].map((m) => {
    const cite = m[1].match(/<cite>([\s\S]*?)<\/cite>/);
    return { words: plain(m[1].replace(/<cite>[\s\S]*?<\/cite>/g, '')), by: cite ? plain(cite[1]) : '' };
  });
}

export function sourcingProblems(body: string): Record<'q' | 'r' | 's' | 't', string[]> {
  const at = body.indexOf('<section class="sources">');
  const article = at < 0 ? body : body.slice(0, at);
  const sources = at < 0 ? '' : body.slice(at);
  const out = { q: [] as string[], r: [] as string[], s: [] as string[], t: [] as string[] };

  for (const m of article.matchAll(/<a href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)) {
    const href = m[1];
    if (href.startsWith('#') || (href.startsWith('/') && !href.startsWith('//'))) continue;
    out.q.push(`“${plain(m[2]) || href}” links to ${host(href) || href} in the article text: a source goes in the Sources list at the end, and the text names it`);
  }

  const pulls = pullQuotes(article);
  const ours = pulls.filter((p) => !p.by);
  if (ours.length > 1) {
    out.r.push(`${ours.length} Beuk lines (pull quotes with no one named under them): ${ours.map((p) => quoted(p.words)).join(', ')}; an article holds one at most`);
  }

  const seen = new Set<string>();
  for (const p of pulls) {
    const key = p.words.toLowerCase();
    if (key && seen.has(key)) out.s.push(`the pull quote ${quoted(p.words)} stands twice`);
    seen.add(key);
  }

  const byLink = new Map<string, string[]>();
  for (const m of sources.matchAll(/<li id="(s\d+)">([\s\S]*?)<\/li>/g)) {
    for (const key of new Set([...m[2].matchAll(/href="([^"]+)"/g)].map((h) => h[1].replace(/\/+$/, '')))) {
      byLink.set(key, [...(byLink.get(key) ?? []), m[1]]);
    }
  }
  for (const [link, ids] of byLink) {
    if (ids.length > 1) out.t.push(`sources ${ids.slice(0, -1).join(', ')} and ${ids[ids.length - 1]} share one link (${host(link)}): each source has its own page`);
  }
  return out;
}
