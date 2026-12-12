// The Beuk editor's second way to read a source page: a real browser, for pages that refuse a plain fetch or
// build their text by script. It writes each page's HTML after it has loaded; the editor reads the text from that.
//
// PLAYWRIGHT_CORE=… [CHROMIUM=…] node fetchpages.mjs <out.json> <url>...
//   out.json: {url: {"html": "...", "status": 200, "final": "<address it ended at>"} or {"error": "..."}}
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE);
const [out, ...urls] = process.argv.slice(2);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, headless: true });
const ctx = await browser.newContext({ locale: 'en-GB' });
const result = {};
for (const url of urls) {
  const page = await ctx.newPage();
  try {
    const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    result[url] = { html: await page.content(), status: res ? res.status() : 0, final: page.url() };
  } catch (e) {
    result[url] = { error: String(e.message || e).split('\n')[0] };
  }
  await page.close();
}
await browser.close();
writeFileSync(out, JSON.stringify(result));
