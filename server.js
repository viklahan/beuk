import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { marked } from "marked";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIR = path.join(__dirname, "client");
const CONTENT_DIR = path.join(__dirname, "content");
const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: false }));

/* ---------------- HTML & frontmatter helpers ---------------- */
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[c]);
}

function parseFrontmatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { data: {}, body: raw };
  const data = {};
  for (const line of m[1].split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    let val = line.slice(idx + 1).trim();
    if (val.startsWith("[") && val.endsWith("]")) {
      val = val
        .slice(1, -1)
        .split(",")
        .map((x) => x.trim().replace(/^['"]|['"]$/g, ""))
        .filter(Boolean);
    } else if (/^['"].*['"]$/.test(val)) {
      val = val.slice(1, -1);
    }
    data[key] = val;
  }
  return { data, body: m[2] };
}

function readSafe(filePath) {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch {
    return null;
  }
}

/* ---------------- Content loaders (cached at boot) ---------------- */
function loadErrors() {
  const raw = readSafe(path.join(CONTENT_DIR, "help", "errors.json"));
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.errors) ? parsed.errors : [];
  } catch {
    return [];
  }
}

function loadGuides() {
  const dir = path.join(CONTENT_DIR, "help", "guides");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .map((f) => {
      const raw = readSafe(path.join(dir, f)) || "";
      const { data, body } = parseFrontmatter(raw);
      const slug = data.slug || f.replace(/\.md$/, "");
      return {
        slug,
        title: data.title || slug,
        blurb: data.blurb || "",
        group: data.group || "write",
        updated: data.updated || "",
        readMinutes: Number(data.readMinutes) || 2,
        related: Array.isArray(data.related) ? data.related : [],
        body,
        html: marked.parse(body),
      };
    })
    .sort((a, b) => a.title.localeCompare(b.title));
}

function loadBlogPosts() {
  const dir = path.join(CONTENT_DIR, "blog", "en");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      const postPath = path.join(dir, d.name, "post.html");
      const raw = readSafe(postPath);
      if (!raw) return null;
      const { data, body } = parseFrontmatter(raw);
      const slug = d.name.replace(/^\d{4}-\d{2}-\d{2}-/, "");
      return {
        dirName: d.name,
        slug,
        title: data.title || slug,
        category: data.category || "Notes",
        date: data.date || d.name.slice(0, 10),
        standfirst: data.standfirst || "",
        readMinutes: Number(data.readMinutes) || 5,
        made: data.made || "",
        thumbnail: data.thumbnail || "thumb.jpg",
        thumbnailAlt: data.thumbnailAlt || data.title || "",
        thumbnailCaption: data.thumbnailCaption || "",
        body,
      };
    })
    .filter(Boolean)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

function loadBowmarket() {
  const dir = path.join(CONTENT_DIR, "bowmarket", "en");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .map((f) => {
      const slug = f.replace(/\.md$/, "");
      const raw = readSafe(path.join(dir, f)) || "";
      const { data, body } = parseFrontmatter(raw);
      const gallery = Array.isArray(data.gallery) ? data.gallery : [];
      const fallbackImg =
        data.image ||
        (gallery[0] ? gallery[0] : fs.existsSync(path.join(dir, `${slug}-1.webp`)) ? `${slug}-1.webp` : "");
      return {
        slug,
        order: Number(data.order) || 99,
        title: data.title || slug,
        subtitle: data.subtitle || "",
        kind: data.kind || "book",
        author: data.author || "",
        deck: data.deck || "",
        pages: data.pages || "",
        trim: data.trim || "",
        image: fallbackImg,
        gallery,
        spine: data.spine || "#14607a",
        spineInk: data.spineInk || "#f8f4e9",
        formats: Array.isArray(data.formats) ? data.formats : [],
        price: data.price || "",
        buy: data.buy || "",
        html: marked.parse(body),
      };
    })
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
}

function loadDrops() {
  const dir = path.join(CONTENT_DIR, "drops", "en");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      const raw = readSafe(path.join(dir, d.name, "drop.md"));
      if (!raw) return null;
      const { data, body } = parseFrontmatter(raw);
      return {
        id: d.name,
        number: Number(data.number) || Number(d.name) || 1,
        kind: data.kind || "drop",
        title: data.title || `Drop ${d.name}`,
        what: data.what || "",
        deck: data.deck || "",
        date: data.date || "",
        button: data.button || "Open in Beuk",
        html: marked.parse(body),
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.number - a.number);
}

const ERRORS = loadErrors();
const GUIDES = loadGuides();
const BLOG_POSTS = loadBlogPosts();
const BOWMARKET = loadBowmarket();
const DROPS = loadDrops();
const FOUNDERS_APPLICATIONS = [];

/* ---------------- Shared page chrome (original Beuk markup) ---------------- */
const BEUK_MARK_SVG = `<svg class="mark" width="24" height="31" viewBox="0 0 703 916" aria-hidden="true"><path fill="currentColor" d="M4.9.7l-3.6.4-.6 23.2c-.4 17.2-.2 886.8.2 891 .1.4 38.3.7 85 .7 82.4 0 85.3-.1 95.8-2.1 20.9-4.1 41.7-6.7 54.8-6.8 18.2-.2 71.9 2.6 85.1 4.4 22.5 3 83.8 5.1 103.9 3.4 38.6-3.1 73.4-12.8 107.6-30 16.6-8.2 23.9-12.7 38.9-23.4 27.7-19.9 52.7-45.7 73.2-75.5 29.7-43.1 48.3-95 55.4-154 2.2-18.2 2.5-67.9.6-84.5-6.8-57.4-23.9-105.2-53.5-149.5-11.6-17.3-21.1-28.6-38.6-46-44-43.8-98-72.5-157.1-83.4-25.3-4.6-30.5-5.1-58.5-5.1-30.2 0-42.9 1.5-70 8-26.5 6.4-50.2 16.8-74.5 32.9-20.6 13.6-41.7 35-56.1 56.8-5.7 8.8-18.4 32.6-17.7 33.4.2.2 3.8-2 8-4.9 23.4-16.3 57.4-29.3 89.8-34.4 15.9-2.4 49.2-2.4 64.5 0 49.4 7.9 92.9 30 129.3 66 42.5 41.9 65.6 92.3 70.3 153.6 1.8 23.5-1 51.1-7.7 75.8-11.2 41.4-34.2 79.8-65.6 109.8-16.5 15.8-38.8 29.3-70.3 42.5-8.7 3.6-27.9 10.4-34 12-32.9 8.7-45.9 11.9-50 12.4-9.7 1.4-32.1 6.9-41.2 10.1-14.4 5.3-32.7 14.5-46.3 23.6-9.8 6.5-15.6 11.4-27.1 22.8-8.4 8.4-17.1 18.2-20.5 23.1l-5.9 8.5-.3-457.3-.2-457.2-76.9 0c-42.3 0-78.1-.2-79.7-.4-1.6-.2-4.5-.1-6.5.1"/><path fill="#c99b3f" d="M27.3 20.1c-6.1 1.8-9.4 9.7-5.9 14.4 1.2 1.7 1.2 2.2-.5 4.4-4.3 5.4-1.1 13 6.4 15.3 5.8 1.8 117.2 1.7 123.4-.1 5-1.4 8.3-5.2 8.3-9.6 0-3.5-3-8-5.8-8.9-1.4-.5-1.7-1.4-1.4-4.4.5-4.9-3.3-9.7-8.6-11.2-4.7-1.3-111.4-1.2-115.9.1M32 224.9c-5.2.4-10.5 1.3-11.7 1.9-5.9 3.2-7.1 10.6-2.4 15.3 1.6 1.6 3.9 2.9 5 2.9 1.8 0 2.1.6 2.1 3.9 0 4.8 2.9 8.6 7.8 10.3 5.5 1.8 104.5 2.4 112.7.7 10.6-2.2 14.8-9.8 9.2-16.6-1.8-2.2-2.3-3.7-1.9-6.8.5-5-2.3-8.9-7.6-10.6-4.3-1.3-97.7-2.2-113.2-1M543.1 310.6c-1.3 1.7-2.1 4.1-2.1 6.5 0 3.3.8 4.8 5.3 9.7 24.9 27.2 41.2 64.5 47.3 108.8 2.4 17.4 2.4 53.2 0 73.4-3.6 29.5-7.9 49.6-16.3 75.5-13.3 41-33.7 79.9-57.9 110.5-3.3 4.1-7.6 10.4-9.6 14-13.8 24.7-41 55.8-60.1 68.8-8.8 6-29.8 17.9-38.4 21.8-15.9 7.2-41.8 17-51.3 19.3-1.9.5-13 3.4-24.5 6.4-11.5 3-23.2 5.8-26 6.1-9.3 1.3-32 6.8-39.8 9.7-13.3 4.9-31.6 14.3-44.2 22.7-12.9 8.5-32 25.9-41.7 37.9-7 8.7-7.6 9.7-5.2 9 1.1-.3 4.4-1.1 7.5-1.7 4.7-.9 7.3-2.4 15.9-9.1 19.1-14.9 40.1-27.6 60-36.5 15.6-6.9 49.3-17.7 68-21.9 43.6-9.6 67.8-18.2 97.5-34.3 34.5-18.7 57.8-36.4 85.5-64.8 26.7-27.3 46.3-55 64-90.4 22.4-44.7 34.5-86.8 39.5-137.9 1.9-19.6 1.9-57.3 0-75.1-4-37.6-16.4-73.6-35.1-101.7-5.6-8.5-7.9-11-14.3-15.6-7.2-5.1-20.7-13.7-21.5-13.7-.3 0-1.4 1.2-2.5 2.6M29 449.5c-7.5 1.8-10.4 5.2-9.7 11.4.4 3.6.1 5.1-1.4 7-4.3 5.3-1.1 13 6.4 15.3 6 1.8 117.3 1.8 123.4 0 7.3-2.2 10.6-9.5 6.8-15-1.2-1.6-1.3-2.7-.5-4.1 3-5.8-.3-13.3-6.8-15.1-5.9-1.6-111.2-1.2-118.2.5M20.3 660.1c-7.3 2.1-9.7 10.7-4.4 15.9 2.5 2.5 2.8 3.5 2.4 7.2-.6 5.4 2.1 9.3 7.5 10.8 2.3.6 25.2 1 62.2 1 37 0 59.9-.4 62.2-1 6.8-1.9 10-9.5 6.2-14.8-1.4-2-1.4-2.4 0-4.4 3.8-5.3.6-12.9-6.2-14.8-4.7-1.3-125.4-1.2-129.9.1M24.3 864.1c-6.1 1.8-9.4 9.7-5.9 14.4 1.2 1.7 1.2 2.2-.5 4.4-4.3 5.4-1.1 13 6.4 15.3 5.8 1.8 120.2 1.7 126.4 0 7.3-2.1 10.6-9.5 6.7-15-1.4-2-1.4-2.4 0-4.4 3.8-5.3.6-12.9-6.2-14.8-4.7-1.3-122.4-1.2-126.9.1"/></svg>`;

function renderSiteShell({ title, description, bodyClass = "", current = "", extraCss = [], extraScripts = [], mainHtml }) {
  const nav = [
    { href: "/features", label: "Features", key: "features" },
    { href: "/ramp", label: "Ramp", key: "ramp" },
    { href: "/compare", label: "Compare", key: "compare" },
    { href: "/school", label: "School", key: "school" },
    { href: "/blog", label: "Blog", key: "blog", opt: true },
    { href: "/help", label: "Help", key: "help", opt: true },
  ]
    .map(
      (n) =>
        `<a class="nl${n.opt ? " opt" : ""}" href="${n.href}"${current === n.key ? ' aria-current="page"' : ""}>${n.label}</a>`
    )
    .join("");
  const cssLinks = ["/assets/fonts/fonts-site.css", "/site/site.css", ...extraCss]
    .map((h) => `<link rel="stylesheet" href="${h}" />`)
    .join("\n    ");
  const scripts = extraScripts.map((s) => `<script src="${s}"></script>`).join("\n    ");
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>${esc(title)} — Beuk</title>
    <meta name="description" content="${esc(description || "Beuk — your EPUB & print studio.")}" />
    <link rel="icon" type="image/png" sizes="192x192" href="/assets/icon-192.png" />
    ${cssLinks}
  </head>
  <body${bodyClass ? ` class="${esc(bodyClass)}"` : ""}>
    <header class="topbar">
      <div class="topbar-in">
        <a class="lockup" href="/?home" aria-label="Beuk — home">
          ${BEUK_MARK_SVG}
          <span><span class="word">beuk</span><span class="sub">beuk.studio</span></span>
          <span class="tagline">your EPUB &amp; print studio</span>
        </a>
        <nav aria-label="Site">
          ${nav}
          <a class="btn-sm" href="/studio">Start writing</a>
        </nav>
      </div>
    </header>
    <main id="top">${mainHtml}</main>
    <footer>
      <div class="wrap">
        <div class="foot-in">
          <div class="fl">
            <a class="lockup" href="/?home" aria-label="Beuk — home">
              ${BEUK_MARK_SVG}
              <span><span class="word" style="font-size:23px">beuk</span><span class="sub">beuk.studio</span></span>
            </a>
            <p>Beuk is a writing and typesetting studio: bring a manuscript in, and send a finished book out as an ebook and in print.</p>
          </div>
          <nav aria-label="Footer">
            <a href="/?home">Home</a>
            <a href="/features">Features</a>
            <a href="/ramp">Ramp</a>
            <a href="/agora">Agora</a>
            <a href="/compare">Compare</a>
            <a href="/school">School</a>
            <a href="/school/bowmarket">Bowmarket</a>
            <a href="/blog">Blog</a>
            <a href="/bodega">Bodega</a>
            <a href="/studio">The studio</a>
            <a href="/help">Help</a>
            <a href="/help/errors">Error dictionary</a>
            <a href="/changelog">Changelog</a>
            <a href="/roadmap">Roadmap</a>
            <a href="/status">Status</a>
            <a href="/privacy">Privacy</a>
            <a href="/terms">Terms</a>
          </nav>
        </div>
        <p class="footline">beuk.studio — your EPUB &amp; print studio · Updated December 2026.</p>
      </div>
    </footer>
    ${scripts}
  </body>
</html>`;
}

function renderHelpShell({ title, description, current = "", mainClass = "h-main", mainHtml, extraScripts = [] }) {
  const nav = [
    { href: "/help", label: "Help", key: "help" },
    { href: "/help/errors", label: "Error dictionary", key: "errors" },
    { href: "/school", label: "School", key: "school" },
    { href: "/blog", label: "Blog", key: "blog" },
    { href: "/changelog", label: "Changelog", key: "changelog" },
    { href: "/roadmap", label: "Roadmap", key: "roadmap" },
    { href: "/support", label: "Support", key: "support" },
  ]
    .map(
      (n) =>
        `<a href="${n.href}"${current === n.key ? ' aria-current="page"' : ""}>${n.label}</a>`
    )
    .join("");
  const scripts = ["/help/help.js", ...extraScripts].map((s) => `<script src="${s}"></script>`).join("\n    ");
  return `<!doctype html>
<html lang="en" data-detail="plain">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${esc(title)} — Beuk</title>
    <meta name="description" content="${esc(description || "Beuk Help — guides, EPUB error dictionary, and status.")}" />
    <link rel="icon" type="image/png" sizes="192x192" href="/assets/icon-192.png" />
    <script src="/help/theme.js"></script>
    <link rel="stylesheet" href="/assets/fonts/fonts.css" />
    <link rel="stylesheet" href="/assets/fonts/fonts-help.css" />
    <link rel="stylesheet" href="/help/help.css" />
  </head>
  <body class="help">
    <header class="hh">
      <div class="hh-in">
        <a class="brand" href="/?home">
          ${BEUK_MARK_SVG}
          <span class="brand-txt">
            <span class="brand-name">beuk</span>
            <span class="brand-sub">reading room</span>
          </span>
        </a>
        <span class="brand-div" aria-hidden="true"></span>
        <nav class="hh-nav" aria-label="Help">${nav}</nav>
        <div class="hh-right">
          <a class="pill is-well" href="/status"><span class="dot" aria-hidden="true"></span>All systems up</a>
          <button type="button" class="theme-btn" data-theme-toggle hidden>Candlelight</button>
          <a class="open-studio" href="/studio">Open studio</a>
        </div>
      </div>
    </header>
    <main class="${esc(mainClass)}" id="top">${mainHtml}</main>
    <footer class="hf">
      <div class="hf-in">
        <p class="foot-note">Beuk — your EPUB &amp; print studio.</p>
        <nav class="hf-links" aria-label="Footer">
          <a href="/?home">Home</a>
          <a href="/features">Features</a>
          <a href="/ramp">Ramp</a>
          <a href="/agora">Agora</a>
          <a href="/school">School</a>
          <a href="/studio">Studio</a>
          <a href="/changelog">Changelog</a>
          <a href="/roadmap">Roadmap</a>
          <a href="/status">Status</a>
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
        </nav>
      </div>
    </footer>
    ${scripts}
  </body>
</html>`;
}

function renderWarmthTemplate(filePath) {
  let html = readSafe(filePath);
  if (!html) return null;
  const kofiUrl = process.env.KOFI_URL || "";
  const supportEmail = process.env.SUPPORT_EMAIL || "";
  html = html.replace(/<!--BEUK_BILLING_GATE-->/g, kofiUrl ? '<script src="/help/billing-gate.js"></script>' : "");
  html = html.replace(/<!--BEUK_SUPPORT_NAV-->/g, '<a href="/support">Support</a>');
  html = html.replace(/<!--BEUK_KOFI_JAR-->/g, "");
  html = html.replace(/<!--BEUK_VERSION-->/g, "");
  html = html.replace(/\{\{KOFI_URL\}\}/g, esc(kofiUrl || "https://ko-fi.com"));
  html = html.replace(/\{\{SUPPORT_EMAIL\}\}/g, esc(supportEmail));
  if (!supportEmail) {
    html = html.replace(/<!--BEUK_IF_SUPPORT-->[\s\S]*?<!--\/BEUK_IF_SUPPORT-->/g, "");
  } else {
    html = html.replace(/<!--\/?BEUK_IF_SUPPORT-->/g, "");
  }
  return html;
}

/* ---------------- Help Search Engine ---------------- */
function runHelpSearch(rawQuery) {
  const q = String(rawQuery || "").trim();
  if (!q) return { codes: [], errors: [], guides: [], sections: [], total: 0, logId: "local" };
  const lower = q.toLowerCase();
  const codeMatches = Array.from(
    new Set((q.match(/\b(?:BEUK-[A-Z]\d{3}|(?:PKG|RSC|OPF|NCX|CSS|HTM|MED|NAV|CHK|ACC)-\d{3})\b/gi) || []).map((c) => c.toUpperCase()))
  );
  const terms = lower.split(/\s+/).filter((t) => t.length > 1);

  const errorHits = [];
  for (const e of ERRORS) {
    const allCodes = [
      e.code,
      ...(e.says || []).map((s) => s.code),
      ...(e.maps?.epubcheck || []),
      ...(e.maps?.validator || []),
    ]
      .filter(Boolean)
      .map((c) => String(c).toUpperCase());
    const matchedCode = codeMatches.find((c) => allCodes.includes(c));
    const hay = `${e.code} ${e.title} ${e.cause} ${(e.says || []).map((s) => `${s.code} ${s.text}`).join(" ")}`.toLowerCase();
    const termHit = terms.length > 0 && terms.every((t) => hay.includes(t));
    if (matchedCode || termHit || hay.includes(lower)) {
      errorHits.push({
        kind: "error",
        code: e.code,
        title: e.title,
        url: `/help/errors/${encodeURIComponent(e.code)}`,
        ref: e.code,
        match: matchedCode ? "code" : "text",
        matchedCode: matchedCode || "",
        snippet: (e.cause || "").slice(0, 180),
      });
    }
  }

  const guideHits = [];
  for (const g of GUIDES) {
    const hay = `${g.title} ${g.blurb} ${g.body}`.toLowerCase();
    if (hay.includes(lower) || (terms.length > 0 && terms.every((t) => hay.includes(t)))) {
      guideHits.push({
        kind: "guide",
        title: g.title,
        url: `/help/${encodeURIComponent(g.slug)}`,
        ref: g.slug,
        match: "text",
        snippet: g.blurb || g.body.slice(0, 160),
      });
    }
  }

  return {
    codes: codeMatches,
    errors: errorHits.slice(0, 12),
    guides: guideHits.slice(0, 10),
    sections: [],
    total: errorHits.length + guideHits.length,
    logId: "local",
  };
}

/* ---------------- API Routes ---------------- */
app.get("/api/health", (_req, res) => {
  res.json({ ok: true, db: "mock" });
});

app.get("/api/config/public", (_req, res) => {
  res.json({
    aris: false,
    support: { email: process.env.SUPPORT_EMAIL || "" },
  });
});

app.get("/api/billing/status", (_req, res) => {
  res.json({
    live: false,
    configured: false,
    checkout: false,
    priceLabel: null,
    trialDays: 21,
    graceDays: 7,
  });
});

app.get("/api/status/public", (_req, res) => {
  res.json({
    overall: "ok",
    headline: "Studio, help, and local preview are up.",
    checkedAt: new Date().toISOString(),
    components: [
      { id: "studio", name: "Studio", state: "ok", summary: "Browser studio is ready and saves locally." },
      { id: "shelf", name: "Shelf", state: "ok", summary: "Local preview mode active (in-memory mock)." },
      { id: "help", name: "Help", state: "ok", summary: `${GUIDES.length} guides and ${ERRORS.length} error codes indexed.` },
      { id: "serverChecks", name: "Server checks", state: "off", summary: "EPUBCheck & PDF/X server jobs require external binaries." },
      { id: "email", name: "Email", state: "off", summary: "SMTP is not configured in preview mode." },
      { id: "backups", name: "Backups", state: "off", summary: "Off-site backups are disabled in preview mode." },
    ],
  });
});

app.get("/api/help/search", (req, res) => {
  res.json(runHelpSearch(req.query.q));
});

app.post("/api/help/search", (req, res) => {
  res.json(runHelpSearch(req.body?.q));
});

app.post("/api/help/search/click", (_req, res) => {
  res.status(204).end();
});

app.post("/api/founders/apply", (req, res) => {
  const { name, email, about } = req.body || {};
  if (!name || !email) {
    return res.status(400).json({ error: "Please include your name and email address." });
  }
  FOUNDERS_APPLICATIONS.push({ name: String(name).slice(0, 120), email: String(email).slice(0, 180), about: String(about || "").slice(0, 1000), at: new Date().toISOString() });
  return res.status(201).json({ ok: true, message: "Thank you — your note has been recorded for this session." });
});

app.get("/api/school/progress", (_req, res) => {
  res.status(401).json({ error: "Sign in to save school progress." });
});

app.post("/api/school/progress", (_req, res) => {
  res.status(401).json({ error: "Sign in to save school progress." });
});

app.get("/api/auth/me", (_req, res) => {
  res.json({ user: null, access: { state: "open", daysLeft: 21, locked: [] } });
});

app.post("/api/auth/reset", (_req, res) => {
  res.status(501).json({ error: "Password reset requires a connected database" });
});

app.post("/api/csp-report", (_req, res) => {
  res.status(204).end();
});

app.all("/api/*", (_req, res) => {
  res.status(501).json({ error: "This API endpoint is not connected in local preview mode." });
});

/* ---------------- Static site pages (Caddyfile parity) ---------------- */
app.get("/", (_req, res) => {
  res.sendFile(path.join(CLIENT_DIR, "site", "index.html"));
});

app.get(["/homeport", "/homeport/"], (_req, res) => {
  res.redirect(302, "/?home");
});

const SITE_PAGES = [
  ["/features", "features.html"],
  ["/ramp", "ramp.html"],
  ["/agora", "agora.html"],
  ["/compare", path.join("compare", "index.html")],
  ["/compare/atticus", path.join("compare", "atticus.html")],
  ["/compare/vellum", path.join("compare", "vellum.html")],
  ["/compare/reedsy-studio", path.join("compare", "reedsy-studio.html")],
  ["/compare/dabble", path.join("compare", "dabble.html")],
  ["/compare/scrivener", path.join("compare", "scrivener.html")],
  ["/compare/novelcrafter", path.join("compare", "novelcrafter.html")],
];

for (const [route, rel] of SITE_PAGES) {
  app.get(route, (req, res) => {
    if (req.path.endsWith("/") && req.path.length > 1) {
      return res.redirect(308, route);
    }
    res.sendFile(path.join(CLIENT_DIR, "site", rel));
  });
}

/* ---------------- Warmth pages ---------------- */
app.get(["/support", "/support/"], (_req, res) => {
  const html = renderWarmthTemplate(path.join(CLIENT_DIR, "support", "index.html"));
  if (!html) return res.status(404).send("Not found");
  res.type("html").send(html);
});

app.get(["/thanks", "/thanks/"], (_req, res) => {
  const html = renderWarmthTemplate(path.join(CLIENT_DIR, "thanks", "index.html"));
  if (!html) return res.status(404).send("Not found");
  res.type("html").send(html);
});

app.get(["/reset", "/reset/"], (_req, res) => {
  res.sendFile(path.join(CLIENT_DIR, "reset", "index.html"));
});

/* ---------------- Studio ---------------- */
app.get(["/studio", "/studio/*"], (_req, res) => {
  res.sendFile(path.join(CLIENT_DIR, "studio", "index.html"));
});

app.get("/index.html", (req, res) => {
  const qs = req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "";
  res.redirect(308, `/studio${qs}`);
});

/* ---------------- Help Reading Room & Error Dictionary ---------------- */
app.get(["/help", "/help/"], (_req, res) => {
  const groups = [
    { key: "write", title: "Write & typeset" },
    { key: "ship", title: "Check & ship" },
    { key: "keep", title: "Keep & share" },
  ];
  const byGroup = { write: [], ship: [], keep: [] };
  for (const g of GUIDES) {
    (byGroup[g.group] || byGroup.write).push(g);
  }
  const guideCols = groups
    .map(
      (grp) => `<div>
        <h3 class="g-col-h">${esc(grp.title)}</h3>
        ${(byGroup[grp.key] || [])
          .map((g) => {
            const isNew = g.updated && g.updated >= "2026-12-01";
            return `<a class="g-item" href="/help/${esc(g.slug)}">
              <span class="g-t">${esc(g.title)}${isNew ? '<span class="new">New</span>' : ""}</span>
              <span class="g-b">${esc(g.blurb)}</span>
            </a>`;
          })
          .join("")}
      </div>`
    )
    .join("");

  const mainHtml = `
    <section class="hero">
      <p class="kicker gold">Help reading room · Updated December 2026</p>
      <h1>Paste a store message, or pick a guide.</h1>
      <p class="lede">${GUIDES.length} task guides and ${ERRORS.length} EPUB, print, and store error codes — every message Beuk knows maps to a plain-language fix.</p>
    </section>

    <div class="search-wrap">
      <form class="h-search big" action="/help/search" method="get" data-help-search>
        <span class="prompt" aria-hidden="true">?</span>
        <textarea name="q" rows="1" placeholder="Search guides or paste an error code like PKG-006, RSC-005, BEUK-C405…" aria-label="Search help"></textarea>
        <button type="button" class="clear" data-search-clear hidden>Clear</button>
        <button type="submit" class="go">Search</button>
      </form>
      <div class="chips">
        <span class="muted">Try:</span>
        <a class="chip mono" href="/help/search?q=PKG-006" data-q="PKG-006">PKG-006</a>
        <a class="chip mono" href="/help/search?q=RSC-005" data-q="RSC-005">RSC-005</a>
        <a class="chip mono" href="/help/search?q=BEUK-C405" data-q="BEUK-C405">BEUK-C405</a>
        <a class="chip" href="/help/search?q=Aris" data-q="Aris">Aris</a>
        <a class="chip" href="/help/search?q=cover" data-q="cover">cover size</a>
        <a class="chip" href="/help/search?q=print" data-q="print">print trim</a>
        <a class="chip ghost" href="/help/errors">Browse all ${ERRORS.length} error codes →</a>
      </div>
      <div class="search-out" data-search-out></div>
    </div>

    <section class="h-sec">
      <div class="sec-head">
        <div>
          <h2>Start where you are</h2>
          <p class="sub">Three common paths through the studio — pick the stage that matches your desk.</p>
        </div>
      </div>
      <div class="paths">
        <div class="path-card">
          <p class="kicker">01 · Start a book</p>
          <h3>Bring your draft in</h3>
          <div class="path-links">
            <a href="/help/import-a-manuscript"><span>Import Word, ODT, RTF, PDF, or EPUB</span><span>→</span></a>
            <a href="/help/scrivenings-and-poem-mode"><span>Scrivenings, Research &amp; Poem Mode</span><span>→</span></a>
            <a href="/help/add-a-cover"><span>Add a cover or print wrap</span><span>→</span></a>
          </div>
        </div>
        <div class="path-card">
          <p class="kicker">02 · Revise &amp; typeset</p>
          <h3>Shape the prose and page</h3>
          <div class="path-links">
            <a href="/help/aris-editor"><span>Aris: on-device checks &amp; Secrets</span><span>→</span></a>
            <a href="/help/typeset-a-chapter"><span>Typeset chapters, drop caps &amp; ornaments</span><span>→</span></a>
            <a href="/help/story-insights"><span>Story Insights, pacing &amp; goals</span><span>→</span></a>
          </div>
        </div>
        <div class="path-card">
          <p class="kicker">03 · Check &amp; ship</p>
          <h3>Clear every store check</h3>
          <div class="path-links">
            <a href="/help/errors"><span>EPUB &amp; store error dictionary (${ERRORS.length})</span><span>→</span></a>
            <a href="/help/check-your-book"><span>Check your book before uploading</span><span>→</span></a>
            <a href="/help/print-interiors"><span>Print interiors, trim sizes &amp; bleed</span><span>→</span></a>
          </div>
        </div>
      </div>
    </section>

    <section class="h-sec">
      <div class="sec-head">
        <div>
          <h2>All ${GUIDES.length} task guides</h2>
          <p class="sub">From bringing a manuscript in to handing a finished file to a store or printer.</p>
        </div>
      </div>
      <div class="g-cols">${guideCols}</div>
    </section>

    <section class="h-status h-lighthouse" aria-labelledby="lh-title">
      <div class="lh-head">
        <div class="lh-head-meta">
          <p class="kicker gold">Harbour watch</p>
          <h2 id="lh-title" style="font-size:24px;margin:0">Live status</h2>
        </div>
        <button type="button" class="lh-meteor" id="lh-meteor" hidden>Send a shooting star</button>
      </div>
      <p class="status-line" id="status-line">Checking the harbour…</p>
      <p class="lh-since" id="lh-since"></p>
      <figure class="lh-plate">
        <div class="lh-scene" id="lighthouse" data-status-url="/api/status/public">
          <div class="tip" id="tip" role="status"></div>
        </div>
        <figcaption class="lh-caption">
          <span>Plate I. The night harbour — each buoy marks a Beuk service.</span>
          <span class="lh-hint">Drag to turn · right-drag to tilt · hover a buoy for details</span>
        </figcaption>
      </figure>
      <div class="lh-legend" aria-label="Signal key">
        <span><i class="is-ok" aria-hidden="true"></i>Up</span>
        <span><i class="is-warn" aria-hidden="true"></i>Needs a look / not set up</span>
        <span><i class="is-bad" aria-hidden="true"></i>Down</span>
      </div>
      <details class="lh-reading">
        <summary>Plain status reading</summary>
        <ul class="status-rows" data-status-rows>
          <li><span class="sr-name">Studio</span><span class="v ok">up</span><span class="note">Browser studio is ready and saves locally.</span></li>
          <li><span class="sr-name">Help</span><span class="v ok">up</span><span class="note">${GUIDES.length} guides and ${ERRORS.length} error codes indexed.</span></li>
          <li><span class="sr-name">Preview</span><span class="v ok">up</span><span class="note">Local Node server listening on port ${PORT}.</span></li>
        </ul>
      </details>
    </section>

    <section class="h-founders" id="founders">
      <p class="kicker gold">Founders' Shelf</p>
      <h2>Help shape what gets built next</h2>
      <p>Tell us what you're writing and what you want Beuk to handle cleanly next.</p>
      <form class="founders-form" id="founders-form">
        <label>Your name <input name="name" required autocomplete="name" /></label>
        <label>Email <input name="email" type="email" required autocomplete="email" /></label>
        <label class="wide">What are you writing? <input name="about" placeholder="A novel, poetry collection, series box set…" /></label>
        <p><button type="submit">Send note</button> <span id="founders-result" class="small muted" role="status" style="margin-left:10px"></span></p>
      </form>
    </section>
  `;

  res.type("html").send(
    renderHelpShell({
      title: "Help",
      current: "help",
      mainHtml,
      extraScripts: ["/assets/vendor/three.r128.min.js", "/help/lighthouse.js"],
    })
  );
});

app.get("/help/search", (req, res) => {
  const q = String(req.query.q || "").trim();
  const r = runHelpSearch(q);
  const renderList = (label, items) =>
    items.length
      ? `<div class="hits"><p class="kicker">${esc(label)} · ${items.length}</p><div class="hit-list">${items
          .map((h) =>
            h.kind === "error"
              ? `<a class="hit err" href="${esc(h.url)}"><span class="code">${esc(h.code)}</span><span class="t">${esc(h.title)}</span><span class="snip">${esc(h.snippet)}</span></a>`
              : `<a class="hit" href="${esc(h.url)}"><span class="t">${esc(h.title)}</span><span class="snip">${esc(h.snippet)}</span></a>`
          )
          .join("")}</div></div>`
      : "";
  const mainHtml = `
    <section class="hero slim">
      <p class="kicker"><a href="/help">← Help</a></p>
      <h1>Search results${q ? ` for “${esc(q)}”` : ""}</h1>
    </section>
    <div class="search-wrap">
      <form class="h-search" action="/help/search" method="get" data-help-search>
        <span class="prompt" aria-hidden="true">?</span>
        <textarea name="q" rows="1" aria-label="Search help">${esc(q)}</textarea>
        <button type="button" class="clear" data-search-clear hidden>Clear</button>
        <button type="submit" class="go">Search</button>
      </form>
      <div class="search-out" data-search-out>
        <div class="results" data-total="${r.total}">
          ${renderList("Error codes", r.errors)}
          ${renderList("Guides", r.guides)}
          ${!r.total && q ? '<div class="no-hits"><p>Nothing in the guides or the error dictionary matches that yet.</p></div>' : ""}
        </div>
      </div>
    </div>
  `;
  res.type("html").send(renderHelpShell({ title: q ? `Search: ${q}` : "Search Help", current: "help", mainHtml }));
});

app.get(["/help/errors", "/help/errors/"], (_req, res) => {
  const catCounts = {};
  for (const e of ERRORS) {
    if (e.category) catCounts[e.category] = (catCounts[e.category] || 0) + 1;
  }
  const cats = Object.keys(catCounts);
  const rows = ERRORS.map((e) => {
    const see = (e.says || [])
      .slice(0, 2)
      .map((s) => s.code)
      .filter(Boolean)
      .join(", ");
    const saysHtml = (e.says || [])
      .map(
        (s) =>
          `<li><span class="from">${esc(s.from)}${s.code ? ` · ${esc(s.code)}` : ""}</span><p class="says">${esc(s.text)}</p></li>`
      )
      .join("");
    const stepsHtml = (e.steps || []).map((st) => `<li>${esc(st)}</li>`).join("");
    return `<details class="err-row" id="${esc(e.code)}" data-cat="${esc(e.category)}">
      <summary>
        <span class="c-code">${esc(e.code)}</span>
        <span class="c-see">${esc(see || e.severity)}</span>
        <span class="c-title">${esc(e.title)}</span>
        <span class="c-cat">${esc(e.category)}</span>
      </summary>
      <div class="err-body">
        <div class="eb-a">
          <p class="cause">${esc(e.cause)}</p>
          ${saysHtml ? `<p class="kicker" style="margin-top:12px">What you may see</p><ul class="says-list">${saysHtml}</ul>` : ""}
        </div>
        <div class="eb-b">
          <p class="kicker">How to fix it</p>
          <ol>${stepsHtml}</ol>
          <p class="links">
            <a href="/help/errors/${encodeURIComponent(e.code)}">Full page &amp; sources →</a>
            ${e.guide ? `<a href="/help/${esc(e.guide)}">Read the guide →</a>` : ""}
          </p>
        </div>
      </div>
    </details>`;
  }).join("");

  const mainHtml = `
    <section class="hero slim">
      <p class="kicker"><a href="/help">← Help</a> · Updated December 2026</p>
      <h1>EPUB &amp; store error dictionary</h1>
      <p class="lede">${ERRORS.length} codes mapped from EPUBCheck, KDP, Apple Books, IngramSpark, Agora writing circles, and Beuk's studio validator.</p>
    </section>
    <div>
      <div class="err-tools">
        <label class="sr-only" for="err-search">Filter error codes</label>
        <input id="err-search" class="err-search" type="search" data-err-search placeholder="Filter by code, store message, or word (e.g. PKG-006, cover, comment)…" />
        <span class="err-count" data-err-count>${ERRORS.length} of ${ERRORS.length} codes</span>
        <button type="button" class="err-toggle" data-err-toggle hidden aria-pressed="false">Expand all</button>
      </div>
      <div class="cat-chips" data-cat-filter>
        <button type="button" class="chip on" data-cat="all" aria-pressed="true">All (${ERRORS.length})</button>
        ${cats.map((c) => `<button type="button" class="chip" data-cat="${esc(c)}" aria-pressed="false">${esc(c)} (${catCounts[c]})</button>`).join("")}
      </div>
      <div class="err-table">
        <div class="err-head">
          <span>Beuk code</span><span>External code</span><span>Meaning</span><span class="c-cat">Area</span>
        </div>
        ${rows}
      </div>
      <p class="err-empty" data-err-empty hidden>No error code matches that filter. Try clearing the search or checking <a href="/help">the full help search</a>.</p>
    </div>
  `;
  res.type("html").send(renderHelpShell({ title: "Error dictionary", current: "errors", mainHtml }));
});

app.get("/help/errors/:code", (req, res) => {
  const code = String(req.params.code || "").toUpperCase();
  const err = ERRORS.find((e) => String(e.code).toUpperCase() === code);
  if (!err) return res.redirect(302, "/help/errors");

  const saysHtml = (err.says || [])
    .map(
      (s) =>
        `<li><span class="from">${esc(s.from)}${s.code ? ` · ${esc(s.code)}` : ""}</span><p class="says">${esc(s.text)}</p></li>`
    )
    .join("");
  const stepsHtml = (err.steps || []).map((st) => `<li>${esc(st)}</li>`).join("");

  const mapRows = [];
  if (err.maps?.epubcheck?.length) mapRows.push(`<tr><th>EPUBCheck</th><td>${err.maps.epubcheck.map((c) => `<code>${esc(c)}</code>`).join(" ")}</td></tr>`);
  if (err.maps?.validator?.length) mapRows.push(`<tr><th>Beuk validator</th><td>${err.maps.validator.map((c) => `<code>${esc(c)}</code>`).join(" ")}</td></tr>`);
  if (err.maps?.stores?.length) mapRows.push(`<tr><th>Stores &amp; printers</th><td>${esc(err.maps.stores.join(", "))}</td></tr>`);

  const sourcesHtml = (err.sources || [])
    .map((s) => `<li>${esc(s)}</li>`)
    .join("");

  const guide = err.guide ? GUIDES.find((g) => g.slug === err.guide) : null;
  const peers = ERRORS.filter((e) => e.category === err.category && e.code !== err.code).slice(0, 4);

  const mainHtml = `
    <article class="err-page">
      <p class="crumbs"><a href="/help">Help</a> / <a href="/help/errors">Error dictionary</a> / ${esc(err.code)}</p>
      <div class="err-chips">
        <span class="code-chip">${esc(err.code)}</span>
        <span class="chip">${esc(err.category)}</span>
        <span class="chip">${esc(err.severity || "error")}</span>
      </div>
      <h1 style="margin:0 0 10px;font-family:var(--serif);font-size:clamp(30px,4vw,42px);line-height:1.1;font-weight:600">${esc(err.title)}</h1>
      <div class="err-cols">
        <div>
          <h2>Why this happens</h2>
          <p class="cause big">${esc(err.cause)}</p>
          ${saysHtml ? `<h2>What you may see</h2><ul class="says-list">${saysHtml}</ul>` : ""}
        </div>
        <div>
          <h2>How to fix it in Beuk</h2>
          <ol class="num-list">${stepsHtml}</ol>
          ${guide ? `<p style="margin-top:16px"><a class="strong" href="/help/${esc(guide.slug)}">Read the full guide: ${esc(guide.title)} →</a></p>` : ""}
          ${mapRows.length ? `<h2>Mapped codes</h2><table class="maps"><tbody>${mapRows.join("")}</tbody></table>` : ""}
          ${sourcesHtml ? `<h2>References</h2><ul class="sources">${sourcesHtml}</ul>` : ""}
        </div>
      </div>
      ${
        peers.length
          ? `<div class="related">
              <span class="kicker">More in ${esc(err.category)}</span>
              ${peers.map((p) => `<a href="/help/errors/${encodeURIComponent(p.code)}"><code>${esc(p.code)}</code> ${esc(p.title)}</a>`).join("")}
            </div>`
          : ""
      }
    </article>
  `;
  res.type("html").send(
    renderHelpShell({
      title: `${err.code}: ${err.title}`,
      description: err.cause,
      current: "errors",
      mainHtml,
    })
  );
});

app.get("/help/:slug", (req, res, next) => {
  if (req.params.slug.includes(".")) return next();
  const guide = GUIDES.find((g) => g.slug === req.params.slug);
  if (!guide) return res.redirect(302, "/help");
  const navLinks = GUIDES.map(
    (g) => `<a href="/help/${esc(g.slug)}"${g.slug === guide.slug ? ' aria-current="page"' : ""}>${esc(g.title)}</a>`
  ).join("");
  const relatedLinks = guide.related
    .map((slug) => GUIDES.find((g) => g.slug === slug))
    .filter(Boolean)
    .map((g) => `<a href="/help/${esc(g.slug)}">${esc(g.title)}</a>`)
    .join("");
  const mainHtml = `
    <div class="g-page">
      <aside class="g-nav" aria-label="Guides">
        <a class="back" href="/help">← All help</a>
        <p class="g-nav-h">Guides (${GUIDES.length})</p>
        ${navLinks}
      </aside>
      <article class="g-art">
        <p class="kicker accent">${esc(guide.group)}</p>
        <h1>${esc(guide.title)}</h1>
        ${guide.blurb ? `<p class="lede">${esc(guide.blurb)}</p>` : ""}
        <div class="g-meta">
          <span>${guide.readMinutes} min read</span>
          ${guide.updated ? `<span class="g-time">Updated ${esc(guide.updated)}</span>` : ""}
        </div>
        <div class="g-sec">${guide.html}</div>
        ${relatedLinks ? `<div class="related"><span class="kicker">Related guides</span>${relatedLinks}</div>` : ""}
      </article>
    </div>
  `;
  res.type("html").send(renderHelpShell({ title: guide.title, description: guide.blurb, current: "help", mainHtml }));
});

/* ---------------- Blog ---------------- */
app.get(["/blog", "/blog/"], (_req, res) => {
  const tiles = BLOG_POSTS.map((p, i) => {
    const thumb = `/blog/${encodeURIComponent(p.slug)}/${encodeURIComponent(p.thumbnail)}`;
    return `<li class="tile${i === 0 ? " newest" : ""}">
      <a href="/blog/${encodeURIComponent(p.slug)}">
        <img class="t-pic" src="${thumb}" alt="${esc(p.thumbnailAlt)}" loading="${i < 3 ? "eager" : "lazy"}" />
        <div class="t-text">
          <span class="t-kick">${esc(p.category)}</span>
          <h2 class="t-title">${esc(p.title)}</h2>
          <p class="t-stand">${esc(p.standfirst)}</p>
          <span class="t-meta">${esc(p.date)} · ${p.readMinutes} min read</span>
        </div>
      </a>
    </li>`;
  }).join("");

  const mainHtml = `
    <div class="wrap">
      <header class="blog-head">
        <p class="kicker">The Beuk Blog</p>
        <h1>Notes on typography, EPUBs, and the craft of making books.</h1>
        <p class="blog-deck">${BLOG_POSTS.length} articles on book design, digital publishing, and indie craft.</p>
      </header>
      <ul class="blog-list">${tiles}</ul>
    </div>
  `;
  res.type("html").send(
    renderSiteShell({
      title: "Blog",
      description: "The Beuk Blog — articles on typography, EPUB craft, and independent publishing.",
      bodyClass: "blog-page",
      current: "blog",
      extraCss: ["/site/blog.css"],
      mainHtml,
    })
  );
});

app.get("/blog/:slug", (req, res, next) => {
  if (req.params.slug.includes(".")) return next();
  const post = BLOG_POSTS.find((p) => p.slug === req.params.slug || p.dirName === req.params.slug);
  if (!post) return res.redirect(302, "/blog");
  const base = `/blog/${encodeURIComponent(post.slug)}/`;
  const rewrittenBody = post.body.replace(/src="(?!https?:|\/)([^"]+)"/g, (_, f) => `src="${base}${encodeURIComponent(f)}"`);
  const mainHtml = `
    <div class="wrap">
      <p class="crumbs"><a href="/blog">All articles</a></p>
      <article class="post">
        <header class="post-head">
          <p class="post-kick">${esc(post.category)}</p>
          <h1>${esc(post.title)}</h1>
          ${post.standfirst ? `<p class="post-stand">${esc(post.standfirst)}</p>` : ""}
          <p class="post-meta">${esc(post.date)} · ${post.readMinutes} min read</p>
          ${post.made ? `<p class="post-note">${esc(post.made)}</p>` : ""}
        </header>
        ${
          post.thumbnail
            ? `<figure class="post-pic"><img src="${base}${encodeURIComponent(post.thumbnail)}" alt="${esc(post.thumbnailAlt)}" />${
                post.thumbnailCaption ? `<figcaption>${esc(post.thumbnailCaption)}</figcaption>` : ""
              }</figure>`
            : ""
        }
        <div class="post-body">${rewrittenBody}</div>
      </article>
    </div>
  `;
  res.type("html").send(
    renderSiteShell({
      title: post.title,
      description: post.standfirst,
      bodyClass: "blog-page",
      current: "blog",
      extraCss: ["/site/blog.css"],
      mainHtml,
    })
  );
});

app.get("/blog/:slug/:asset", (req, res) => {
  const post = BLOG_POSTS.find((p) => p.slug === req.params.slug || p.dirName === req.params.slug);
  if (!post) return res.status(404).end();
  const safe = path.basename(req.params.asset);
  const full = path.join(CONTENT_DIR, "blog", "en", post.dirName, safe);
  if (!fs.existsSync(full)) return res.status(404).end();
  res.sendFile(full);
});

/* ---------------- Beuk School & Bowmarket ---------------- */
const SCHOOL_COURSES = [
  { slug: "maiden-voyage", title: "Maiden voyage", blurb: "From an empty desk to a finished EPUB in one sitting.", img: "/site/school/maiden-voyage.webp", stages: "idea draft", band: "Start" },
  { slug: "bring-your-own-book", title: "Bring your own book", blurb: "Importing Word, Markdown, RTF, PDF and EPUB cleanly.", img: "/site/school/bring-your-own-book.webp", stages: "draft ship", band: "Start" },
  { slug: "the-working-draft", title: "The working draft", blurb: "Chapters, notes, footnotes, images and Poem Mode.", img: "/site/school/the-working-draft.webp", stages: "draft", band: "Write" },
  { slug: "a-look-of-its-own", title: "A look of its own", blurb: "Typefaces, themes, drop caps, ornaments and page rhythm.", img: "/site/school/a-look-of-its-own.webp", stages: "draft ship", band: "Write" },
  { slug: "covers-that-sell", title: "Covers that sell", blurb: "Cover layouts, spine arithmetic and print wraps.", img: "/site/school/covers-that-sell.webp", stages: "ship", band: "Ship" },
  { slug: "print-properly", title: "Print properly", blurb: "Trim sizes, margins, bleed, facing pages and PDF/X-1a.", img: "/site/school/print-properly.webp", stages: "ship", band: "Ship" },
  { slug: "getting-to-the-stores", title: "Getting to the stores", blurb: "Eleven store presets, validation and EPUBCheck.", img: "/site/school/getting-to-the-stores.webp", stages: "ship", band: "Ship" },
  { slug: "box-sets-and-series", title: "Box sets and series", blurb: "Binding multiple volumes under one cover and contents.", img: "/site/school/box-sets-and-series.webp", stages: "ship", band: "Ship" },
];

app.get(["/school", "/school/"], (_req, res) => {
  const bands = ["Start", "Write", "Ship"]
    .map((band) => {
      const cards = SCHOOL_COURSES.filter((c) => c.band === band)
        .map(
          (c) => `<a class="cc" href="/help" data-stages="${c.stages}">
            <span class="thumb"><img src="${c.img}" alt="${esc(c.title)}" loading="lazy" /><span class="t">${esc(c.title)}</span></span>
            <span class="cb"><span class="b">${esc(c.blurb)}</span><span class="meta"><span class="n">Read in Help →</span></span></span>
          </a>`
        )
        .join("");
      return `<div class="band"><div class="band-h"><h2>${esc(band)}</h2></div><div class="grid">${cards}</div></div>`;
    })
    .join("");

  const mainHtml = `
    <div class="wrap">
      <header class="s-hero">
        <p class="kicker">Beuk School</p>
        <h1>Learn the craft of setting and shipping your own book.</h1>
        <p class="lede">Courses, practical guides, and the <a href="/school/bowmarket">Bowmarket bookshop</a> — real editions typeset in Beuk that you can turn in 3D.</p>
      </header>
      <section class="stages">
        <p class="kicker">Where are you with your book?</p>
        <div class="chips">
          <button type="button" class="chip" data-stage="idea" aria-pressed="false">Just an idea</button>
          <button type="button" class="chip" data-stage="draft" aria-pressed="false">Drafting</button>
          <button type="button" class="chip" data-stage="ship" aria-pressed="false">Ready to publish</button>
          <a class="chip" href="/school/bowmarket" style="text-decoration:none">Visit Bowmarket (${BOWMARKET.length} books) →</a>
        </div>
        <p class="say" data-stage-say>Pick a stage to highlight the courses for where you are.</p>
      </section>
      <section class="shelf">${bands}</section>
    </div>
  `;
  res.type("html").send(
    renderSiteShell({
      title: "School",
      description: "Beuk School — free courses and the Bowmarket bookshop.",
      bodyClass: "school",
      current: "school",
      extraCss: ["/site/school.css"],
      extraScripts: ["/site/school.js"],
      mainHtml,
    })
  );
});

function render3DBookHtml(item) {
  const imgUrl = item.image ? `/school/bowmarket/media/${encodeURIComponent(item.image)}` : "";
  return `<span class="bk" style="--a:1.5;--t:0.14;--sp:${esc(item.spine)};--si:${esc(item.spineInk)}">
    <span class="bk-in">
      <span class="bk-f bk-front">
        ${imgUrl ? `<img src="${imgUrl}" alt="${esc(item.title)}" loading="lazy" />` : ""}
        <span class="bk-band">
          <small>${esc(item.author)}</small>
          <b>${esc(item.title)}</b>
        </span>
      </span>
      <span class="bk-f bk-back"><span>${esc(item.deck)}</span></span>
      <span class="bk-f bk-spine"><span>${esc(item.title)}</span></span>
      <span class="bk-f bk-edge"></span>
      <span class="bk-f bk-head"></span>
      <span class="bk-f bk-foot"></span>
    </span>
  </span>`;
}

app.get(["/school/bowmarket", "/school/bowmarket/"], (_req, res) => {
  const cards = BOWMARKET.map(
    (b) => `<article class="bm-card">
      <a class="bm-pic" href="/school/bowmarket/${encodeURIComponent(b.slug)}">
        <span class="bk-row">${render3DBookHtml(b)}</span>
      </a>
      <p class="bm-kind">${esc(b.kind)}${b.trim ? ` · ${esc(b.trim)}` : ""}</p>
      <h3><a href="/school/bowmarket/${encodeURIComponent(b.slug)}">${esc(b.title)}</a></h3>
      ${b.author ? `<p class="bm-by">${esc(b.author)}</p>` : ""}
      <p class="bm-deck">${esc(b.deck)}</p>
      <div class="bm-row">
        <a class="bm-more" href="/school/bowmarket/${encodeURIComponent(b.slug)}">Inspect edition →</a>
      </div>
    </article>`
  ).join("");

  const mainHtml = `
    <div class="wrap">
      <p class="crumbs"><a href="/school">← Beuk School</a></p>
      <header class="s-hero tight">
        <p class="kicker">Bowmarket</p>
        <h1>Books set and printed in Beuk.</h1>
        <p class="lede">Pick any edition to inspect it in 3D and browse its interior spreads.</p>
      </header>
      <section class="bm-shelf">
        <div class="bm-grid">${cards}</div>
      </section>
    </div>
  `;
  res.type("html").send(
    renderSiteShell({
      title: "Bowmarket",
      description: "Bowmarket — editions typeset and printed in Beuk.",
      bodyClass: "school",
      current: "school",
      extraCss: ["/site/school.css", "/site/bowmarket.css"],
      mainHtml,
    })
  );
});

app.get("/school/bowmarket/media/:asset", (req, res) => {
  const safe = path.basename(req.params.asset);
  const full = path.join(CONTENT_DIR, "bowmarket", "en", safe);
  if (!fs.existsSync(full)) return res.status(404).end();
  res.sendFile(full);
});

app.get("/school/bowmarket/:slug", (req, res) => {
  const item = BOWMARKET.find((b) => b.slug === req.params.slug);
  if (!item) return res.redirect(302, "/school/bowmarket");
  const galleryHtml = item.gallery.length
    ? `<section class="bm-gallery">
        <h2>Inside the edition</h2>
        <div class="bm-strip">
          ${item.gallery
            .map(
              (g, idx) =>
                `<figure><img src="/school/bowmarket/media/${encodeURIComponent(g)}" alt="${esc(item.title)} spread ${idx + 1}" loading="lazy" /></figure>`
            )
            .join("")}
        </div>
      </section>`
    : "";

  const mainHtml = `
    <div class="wrap">
      <p class="crumbs"><a href="/school">Beuk School</a> / <a href="/school/bowmarket">Bowmarket</a></p>
      <section class="bm-item">
        <figure class="bm-hero">
          <div class="bm-stage" data-turn tabindex="0" aria-label="Turn ${esc(item.title)} in 3D">
            <div class="bk-row">${render3DBookHtml(item)}</div>
          </div>
          <figcaption><span class="bm-turn-hint" hidden>Drag or use arrow keys to turn the book · </span>${esc(item.trim || "Print edition")}</figcaption>
        </figure>
        <div class="bm-info">
          <p class="kicker">${esc(item.kind)}</p>
          <h1>${esc(item.title)}</h1>
          ${item.author ? `<p class="bm-sub">by ${esc(item.author)}</p>` : ""}
          <p class="bm-deck">${esc(item.deck)}</p>
          <dl class="bm-facts">
            ${item.pages ? `<div><dt>Pages</dt><dd>${esc(item.pages)}</dd></div>` : ""}
            ${item.trim ? `<div><dt>Trim</dt><dd>${esc(item.trim)}</dd></div>` : ""}
            ${item.formats.length ? `<div><dt>Formats</dt><dd>${esc(item.formats.join(", "))}</dd></div>` : ""}
          </dl>
          <div class="bm-blurb">${item.html}</div>
        </div>
      </section>
      ${galleryHtml}
    </div>
  `;
  res.type("html").send(
    renderSiteShell({
      title: `${item.title} — Bowmarket`,
      description: item.deck,
      bodyClass: "school",
      current: "school",
      extraCss: ["/site/school.css", "/site/bowmarket.css"],
      extraScripts: ["/site/bowmarket.js"],
      mainHtml,
    })
  );
});

/* ---------------- Bodega Drops ---------------- */
app.get(["/bodega", "/bodega/", "/bodega/:num"], (req, res) => {
  const selected = req.params.num
    ? DROPS.find((d) => d.id === req.params.num || String(d.number) === req.params.num) || DROPS[0]
    : DROPS[0];
  const mainHtml = selected
    ? `<div class="wrap" style="padding:48px 22px;max-width:780px">
        <p class="kicker">Bodega · Drop ${String(selected.number).padStart(3, "0")} · ${esc(selected.kind)}</p>
        <h1 style="font-size:clamp(32px,5vw,48px);margin-bottom:12px">${esc(selected.title)}</h1>
        <p style="font-family:var(--book);font-style:italic;color:var(--muted);font-size:19px">${esc(selected.deck)}</p>
        <div style="margin-top:28px;font-family:var(--book);font-size:18px;line-height:1.7">${selected.html}</div>
        <p style="margin-top:28px"><a class="btn" href="/studio">${esc(selected.button)} →</a></p>
      </div>`
    : `<div class="wrap" style="padding:60px 22px"><h1>Bodega</h1><p>No drops published yet.</p></div>`;
  res.type("html").send(
    renderSiteShell({
      title: selected ? `${selected.title} — Bodega` : "Bodega",
      description: selected?.what || "Beuk Bodega drops.",
      extraCss: ["/site/drops.css"],
      mainHtml,
    })
  );
});

/* ---------------- Changelog, Roadmap, Legal, Status ---------------- */
function classifyChangelogArea(title, body) {
  const t = `${title} ${body.slice(0, 220)}`.toLowerCase();
  if (/^fixed:|fix\b|no longer|bug|repair\b/.test(title.toLowerCase())) return "Fixes";
  if (/agora|circle|comment|share|reviewer|co-author|viewer/.test(t)) return "Collaboration";
  if (/import|export|epub|kdp|kindle|pdf|word|odt|rtf|store|check|preset|backup/.test(t)) return "Import & Export";
  if (/signature|drop cap|poem|print|type|font|frontispiece|margin|spacing|ornament|title page|style|cover/.test(t)) return "Typesetting";
  return "Writing";
}

function parseChangelogReleases(md) {
  const lines = md.split(/\r?\n/);
  const entries = [];
  let cur = null;
  for (const line of lines) {
    const m = line.match(/^##\s+(\d{4}-\d{2}-\d{2})\s+[—–-]\s+(.+)$/);
    if (m) {
      if (cur) entries.push(cur);
      cur = { date: m[1], title: m[2].trim(), bodyLines: [] };
    } else if (cur) {
      cur.bodyLines.push(line);
    }
  }
  if (cur) entries.push(cur);

  // Group by date (keep latest 45 release dates for crisp browsing)
  const grouped = [];
  const byDate = new Map();
  for (const e of entries) {
    const body = e.bodyLines.join("\n").trim();
    const area = classifyChangelogArea(e.title, body);
    const item = { date: e.date, title: e.title, area, html: marked.parse(body) };
    if (!byDate.has(e.date)) {
      if (grouped.length >= 45) break;
      const bucket = { date: e.date, items: [] };
      byDate.set(e.date, bucket);
      grouped.push(bucket);
    }
    byDate.get(e.date).items.push(item);
  }
  return { grouped, totalEntries: entries.length };
}

app.get("/changelog", (_req, res) => {
  const md = readSafe(path.join(__dirname, "CHANGELOG.md")) || "# Changelog\n\nNo entries yet.";
  const { grouped, totalEntries } = parseChangelogReleases(md);
  const allShownItems = grouped.flatMap((g) => g.items);
  const areaOrder = ["Writing", "Typesetting", "Import & Export", "Collaboration", "Fixes"];
  const areaCounts = {};
  for (const it of allShownItems) {
    areaCounts[it.area] = (areaCounts[it.area] || 0) + 1;
  }

  const chipsHtml = areaOrder
    .filter((a) => areaCounts[a])
    .map((a) => `<button type="button" class="cl-chip" data-area="${esc(a)}" aria-pressed="false">${esc(a)} <b>${areaCounts[a]}</b></button>`)
    .join("");

  const sideHtml = grouped
    .map(
      (g, idx) =>
        `<a href="#rel-${esc(g.date)}"${idx === 0 ? ' class="on"' : ""}><time datetime="${esc(g.date)}">${esc(g.date)}</time><span>${esc(g.items[0]?.title || "")}</span></a>`
    )
    .join("");

  const relsHtml = grouped
    .map(
      (g, idx) => `<section class="cl-rel" id="rel-${esc(g.date)}">
        <div class="cl-h">
          <time datetime="${esc(g.date)}">${esc(g.date)}</time>
          <span class="cl-title">${g.items.length === 1 ? "1 change" : `${g.items.length} changes`}</span>
        </div>
        <div class="cl-table">
          ${g.items
            .map(
              (it, j) => `<details class="cl-row" data-area="${esc(it.area)}"${idx === 0 && j === 0 ? " open" : ""}>
                <summary>
                  <span class="cl-t"><strong>${esc(it.title)}</strong></span>
                  <span class="cl-tag" data-area="${esc(it.area)}">${esc(it.area)}</span>
                </summary>
                <div class="cl-body">${it.html}</div>
              </details>`
            )
            .join("")}
        </div>
      </section>`
    )
    .join("");

  const latestDate = grouped[0]?.date || "2026-12-23";
  const mainHtml = `
    <div class="cl" id="cl">
      <div class="cl-top">
        <div>
          <p class="kicker gold">Release log · Latest ${esc(latestDate)}</p>
          <h1>What changed in Beuk</h1>
          <p class="cl-intro">Every entry exists because a writer needed the book on their desk to be easier to make well. Click any row to read the full note.</p>
        </div>
        <div class="cl-card">
          <p><strong>${allShownItems.length} recent changes</strong> across ${grouped.length} release days (${totalEntries} total in history).</p>
          <p>See what is next on the <a href="/roadmap">Roadmap →</a> or inspect live services on <a href="/status">Status →</a>.</p>
        </div>
      </div>

      <div class="cl-tools">
        <div class="cl-search">
          <label class="sr-only" for="cl-q">Search changelog</label>
          <input id="cl-q" type="search" placeholder="Search changes (e.g. Aris, Poem Mode, Agora)…" />
        </div>
        <div class="cl-chips" role="group" aria-label="Filter by area">${chipsHtml}</div>
        <p class="cl-count"><span id="cl-n">${allShownItems.length}</span> shown</p>
      </div>

      <div class="cl-layout">
        <nav class="cl-side" aria-label="Release dates">
          <p class="cl-side-h">Releases</p>
          ${sideHtml}
        </nav>
        <div>
          ${relsHtml}
          <p class="cl-empty" id="cl-empty" hidden>No release notes match those filters. Clear the search or area chips to view all changes.</p>
        </div>
      </div>
    </div>
  `;
  res.type("html").send(renderHelpShell({ title: "Changelog", description: "What changed in Beuk — searchable release log.", current: "changelog", mainHtml }));
});

app.get("/roadmap", (_req, res) => {
  const inProgress = [
    {
      title: "Agora writing circles — public rollout",
      lead: "Live co-authoring, role-scoped exports, and assignable comments are built and tested; preparing the switch-on for hosted shelves.",
      more: "Owners and co-authors manage exports, reviewers assign and resolve feedback with pre-export comment checks, and viewers read without accidental edits.",
    },
    {
      title: "Aris rules beyond English",
      lead: "Extending Beuk's on-device editor so filter-word and cadence checks work in Spanish, French, German, and Portuguese as cleanly as English.",
      more: "Today Aris runs full prose checks in English and repeat detection in any space-separated language — always locally on your device, with zero external API calls.",
    },
  ];

  const planned = [
    {
      title: "Series bible & cross-volume continuity audit",
      lead: "Check timelines, handoff inventories, and Story Secrets across every book in a series Covenant.",
      more: "Surface when a character knows a secret in Book 2 before it was revealed in Book 1, or when dates drift between volumes.",
    },
    {
      title: "Custom ornament & fleuron library",
      lead: "Upload clean vector scene dividers and chapter flourishes once and reuse them across any book in your library.",
      more: "Every ornament previews in both ebook dark/light modes and prints cleanly in PDF/X-1a without raster blur.",
    },
    {
      title: "Guided store-submission preflight",
      lead: "One-screen preflight tying EPUBCheck, KDP, Apple Books, and IngramSpark checks directly to the Error Dictionary.",
      more: "Jump straight from any flagged warning to the exact paragraph, image, or print cover wrap setting that resolves it.",
    },
    {
      title: "Visual diff for History snapshots",
      lead: "Compare any two saved revisions side by side before restoring a chapter or merging edits from another device.",
      more: "Keep your dismissed Aris findings intact while reviewing exact word-level changes.",
    },
  ];

  const exploring = [
    {
      title: "Direct print proof overlay",
      lead: "Inspect facing-page spread balance, widows, orphans, and gutter margins with a live caliper ruler.",
      more: "Designed for illustrated editions and multi-volume box sets where facing spreads need balanced visual weight.",
    },
    {
      title: "Audiobook narrator cues",
      lead: "Pronunciation notes and character voice cues kept in the studio Notebook and exported alongside narration scripts.",
      more: "Keeps your reader-facing EPUB and print interior untouched while giving narrators a clean pronunciation sheet.",
    },
    {
      title: "Custom CSS recipe inspector",
      lead: "Preview how custom style overrides behave across Kindle, Apple Books, Kobo, and print engines before exporting.",
      more: "Shows which properties each store honours and flags anything that triggers EPUBCheck CSS warnings.",
    },
  ];

  const shipped = [
    { when: "2026-12-23", title: "Aris, Beuk's on-device editor & Story Secrets", lead: "Local prose checks for repeats, filter words, speaker habits, and secret leaks — plus persistent dismissed memory." },
    { when: "2026-12-22", title: "Scrivenings, Research desk & Poem Mode print/index", lead: "Read and edit every chapter as one continuous page, keep Notebook files beside your draft, and publish poetry with an Index of First Lines." },
    { when: "2026-12-16", title: "Agora comment assignments & pre-export guard", lead: "Assign comments to circle members, filter assigned feedback, and review open comments before exporting." },
    { when: "2026-12-15", title: "Smart structure repair for Word, ODT, RTF & PDF imports", lead: "Detect unstyled chapter breaks and rebuild sections directly from a manuscript's typed Table of Contents." },
    { when: "2026-12-12", title: "My Signatures, frontispieces, local dictation & guided tours", lead: "Turn your handwritten signature into a crisp glyph font, add facing frontispieces, and dictate on device with no cloud recording." },
  ];

  const mainHtml = `
    <div class="rm">
      <div class="rm-top">
        <div>
          <p class="kicker gold">Product direction</p>
          <h1>Where Beuk is headed</h1>
          <p class="rm-intro">Built around one rule: a writer should be able to draft, revise, typeset, and ship an ebook and print edition without leaving the desk or handing their manuscript to third-party trackers.</p>
        </div>
        <p class="rm-updated">Updated December 2026</p>
      </div>

      <nav class="rm-jumps" aria-label="Roadmap sections">
        <a class="rm-jump" href="#rm-now">In progress <b>${inProgress.length}</b></a>
        <a class="rm-jump" href="#rm-next">Planned <b>${planned.length}</b></a>
        <a class="rm-jump" href="#rm-later">Exploring <b>${exploring.length}</b></a>
        <a class="rm-jump" href="#rm-done">Recently shipped <b>${shipped.length}</b></a>
      </nav>

      <div class="rm-key">
        <p>Planned items are listed in build order. Have a craft problem you want solved next? Leave a note on the <a href="/help#founders">Founders' Shelf</a> or browse the full <a href="/changelog">Changelog</a>.</p>
      </div>

      <div class="rm-board">
        <section class="rm-col rm-in-progress" id="rm-now">
          <div class="rm-head"><h2>In progress</h2><span class="rm-count">${inProgress.length}</span></div>
          <p class="rm-note">Actively being built and tested now.</p>
          <ul class="rm-list">
            ${inProgress
              .map(
                (it) => `<li class="rm-item">
                  <div>
                    <h3 class="rm-t">${esc(it.title)}</h3>
                    <p class="rm-lead">${esc(it.lead)}</p>
                    <details class="rm-more"><summary>More</summary><p>${esc(it.more)}</p></details>
                  </div>
                </li>`
              )
              .join("")}
          </ul>
        </section>

        <section class="rm-col rm-planned" id="rm-next">
          <div class="rm-head"><h2>Planned</h2><span class="rm-count">${planned.length}</span></div>
          <p class="rm-note">Next up, in build order.</p>
          <ol class="rm-list">
            ${planned
              .map(
                (it, idx) => `<li class="rm-item">
                  <span class="rm-n">${idx + 1}</span>
                  <div>
                    <h3 class="rm-t">${esc(it.title)}</h3>
                    <p class="rm-lead">${esc(it.lead)}</p>
                    <details class="rm-more"><summary>More</summary><p>${esc(it.more)}</p></details>
                  </div>
                </li>`
              )
              .join("")}
          </ol>
        </section>

        <section class="rm-col rm-exploring" id="rm-later">
          <div class="rm-head"><h2>Exploring</h2><span class="rm-count">${exploring.length}</span></div>
          <p class="rm-note">Ideas under active study — shapes may change.</p>
          <ul class="rm-list">
            ${exploring
              .map(
                (it) => `<li class="rm-item">
                  <div>
                    <h3 class="rm-t">${esc(it.title)}</h3>
                    <p class="rm-lead">${esc(it.lead)}</p>
                    <details class="rm-more"><summary>More</summary><p>${esc(it.more)}</p></details>
                  </div>
                </li>`
              )
              .join("")}
          </ul>
        </section>

        <section class="rm-col rm-shipped" id="rm-done">
          <div class="rm-head"><h2>Recently shipped</h2><span class="rm-count">${shipped.length}</span></div>
          <p class="rm-note">Highlights from December 2026 — see every detail in the <a href="/changelog">Changelog</a>.</p>
          <ul class="rm-list">
            ${shipped
              .map(
                (it) => `<li class="rm-item">
                  <span class="rm-when">${esc(it.when)}</span>
                  <div>
                    <h3 class="rm-t">${esc(it.title)}</h3>
                    <p class="rm-lead">${esc(it.lead)}</p>
                  </div>
                </li>`
              )
              .join("")}
          </ul>
        </section>
      </div>
    </div>
  `;
  res.type("html").send(renderHelpShell({ title: "Roadmap", description: "Where Beuk is headed — in progress, planned, exploring, and recently shipped.", current: "roadmap", mainHtml }));
});

app.get("/status", (_req, res) => {
  const mainHtml = `
    <section class="hero slim">
      <p class="kicker gold">Harbour watch</p>
      <h1>Beuk status</h1>
      <p class="lede">The lighthouse sweeps while the server answers; each buoy in the channel reports a service.</p>
    </section>
    <section class="h-status h-lighthouse" aria-labelledby="status-line">
      <div class="lh-head">
        <div class="lh-head-meta">
          <p class="status-line" id="status-line">Checking the harbour…</p>
          <p class="lh-since" id="lh-since"></p>
        </div>
        <button type="button" class="lh-meteor" id="lh-meteor" hidden>Send a shooting star</button>
      </div>
      <figure class="lh-plate">
        <div class="lh-scene" id="lighthouse" data-status-url="/api/status/public">
          <div class="tip" id="tip" role="status"></div>
        </div>
        <figcaption class="lh-caption">
          <span>Plate I. The night harbour — each buoy marks a Beuk service.</span>
          <span class="lh-hint">Drag to turn · right-drag to tilt · double-click to recentre</span>
        </figcaption>
      </figure>
      <div class="lh-legend" aria-label="Signal key">
        <span><i class="is-ok" aria-hidden="true"></i>Up</span>
        <span><i class="is-warn" aria-hidden="true"></i>Needs a look / not set up</span>
        <span><i class="is-bad" aria-hidden="true"></i>Down</span>
      </div>
      <details class="lh-reading" open>
        <summary>Plain status reading</summary>
        <ul class="status-rows" data-status-rows>
          <li><span class="sr-name">Studio</span><span class="v ok">up</span><span class="note">Browser studio is ready and saves locally.</span></li>
          <li><span class="sr-name">Shelf</span><span class="v ok">up</span><span class="note">Local preview mode active.</span></li>
          <li><span class="sr-name">Help</span><span class="v ok">up</span><span class="note">${GUIDES.length} guides and ${ERRORS.length} error codes indexed.</span></li>
        </ul>
      </details>
    </section>
  `;
  res.type("html").send(
    renderHelpShell({
      title: "Status",
      description: "Live harbour status for Beuk Studio, Help, and publishing services.",
      mainHtml,
      extraScripts: ["/assets/vendor/three.r128.min.js", "/help/lighthouse.js"],
    })
  );
});

app.get(["/privacy", "/terms"], (req, res) => {
  const isPrivacy = req.path === "/privacy";
  const mainHtml = isPrivacy
    ? `<div class="wrap">
        <article class="legal">
          <h1>Privacy</h1>
          <p class="legal-date">Last updated: December 2026</p>
          <div class="legal-who">
            <p><strong>Plain-English summary:</strong> Your books stay on your device unless you choose to sync, share a reading link, or invite a writing circle.</p>
            <p>We run zero ad trackers, zero third-party analytics, and never train models on your writing.</p>
          </div>
          <h2>1. Local-first manuscripts</h2>
          <p>When you write in Beuk Studio, your chapters, Research files, covers, signatures, and Aris dismissed findings save directly in your browser's local storage (IndexedDB). You can work offline and export an EPUB, print PDF, Word document, or full backup at any time.</p>
          <h2>2. Aris, dictation, and on-device tools</h2>
          <p>Aris runs rule-based checks strictly on your own device — your prose is never sent to an outside AI provider. Dictation uses on-device speech recognition when available and never uploads recordings to Beuk servers.</p>
          <h2>3. Self-hosted fonts and libraries</h2>
          <p>Every typeface (Literata, Karla, IBM Plex Mono, EB Garamond, and the full bundled book-font library) and every script is served directly from Beuk. Loading a page never pings external font CDNs or analytics beacons.</p>
          <h2>4. Optional sync, beta links, and Agora circles</h2>
          <p>If you sign in to sync across devices, publish a beta-reader link, or collaborate in an Agora writing circle, only the content you explicitly choose to sync or share is stored on the shelf. Deleting your account removes your synced books, signatures, and preferences, and you can download a complete archive beforehand via <strong>Download all my data</strong>.</p>
          <p class="legal-other">Also read: <a href="/terms">Terms of use</a> · <a href="/help/saving">How Beuk saves your work</a></p>
        </article>
      </div>`
    : `<div class="wrap">
        <article class="legal">
          <h1>Terms of use</h1>
          <p class="legal-date">Last updated: December 2026</p>
          <div class="legal-who">
            <p><strong>Your words belong to you.</strong> Beuk claims no rights, licence, or share of royalties over anything you write, typeset, illustrate, or export.</p>
          </div>
          <h2>1. Ownership &amp; exports</h2>
          <p>You retain full copyright and publishing rights to your manuscripts, covers, signatures, and finished EPUB, PDF/X-1a, DOCX, and HTML exports. You are free to publish and sell books made in Beuk on any store or press without attribution or fees.</p>
          <h2>2. Open formats &amp; no lock-in</h2>
          <p>Beuk exports standard EPUB 3, print-ready PDF, Word (.docx), Markdown, and self-contained backups. Even if a hosted plan lapses, your local books and exports remain accessible on your device.</p>
          <h2>3. Writing circles &amp; shared links</h2>
          <p>When you share a beta-reader link or invite co-authors, reviewers, or viewers into an Agora writing circle, you are responsible for who receives access. Circle owners control member roles and export permissions.</p>
          <h2>4. Responsible use &amp; availability</h2>
          <p>Beuk is provided as a craft studio in good faith. Always keep local backups of manuscripts before submitting final files to printers or retail stores. Check live service health anytime on the <a href="/status">Status page</a>.</p>
          <p class="legal-other">Also read: <a href="/privacy">Privacy policy</a> · <a href="/help">Help reading room</a></p>
        </article>
      </div>`;
  res.type("html").send(
    renderSiteShell({
      title: isPrivacy ? "Privacy" : "Terms",
      description: isPrivacy ? "Beuk Privacy — local-first writing, self-hosted fonts, zero trackers." : "Beuk Terms — you keep 100% ownership of your books and exports.",
      bodyClass: "legal-page",
      extraCss: ["/site/legal.css"],
      mainHtml,
    })
  );
});

/* ---------------- Static assets under client/ ---------------- */
app.use((req, res, next) => {
  if (/^\/_/.test(req.path)) return res.status(404).end();
  next();
});

app.use(
  express.static(CLIENT_DIR, {
    etag: true,
    setHeaders(res) {
      res.setHeader("Cache-Control", "no-cache");
    },
  })
);

/* ---------------- Fallback (Caddyfile parity) ---------------- */
app.use((req, res) => {
  if (/\.[^/]+$/.test(req.path)) {
    return res.status(404).send("Not found");
  }
  const qs = req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "";
  res.redirect(302, `/studio${qs}`);
});

app.listen(PORT, HOST, () => {
  console.log(`Beuk server listening on http://${HOST}:${PORT}`);
});
