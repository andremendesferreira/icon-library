"use strict";
/**
 * Server for the site: static files, a few generated routes and the small
 * "buy me a coffee" API (scripts/coffee.js).
 *
 *   npm start                 → http://localhost:8080
 *   PORT=3000 npm start       → another port
 *
 * Why a server at all: opened straight from disk (file://), the browser blocks
 * the fetch of json/icons-categories.json, and the Clipboard API only works in a
 * secure context (https:// or localhost).
 *
 * Optional environment variables:
 *   SITE_URL               public address (https://example.com), used in
 *                          sitemap.xml and robots.txt; without it, the
 *                          address of the request is used
 *   ADSENSE_PUBLISHER_ID   pub-… ID; enables /ads.txt for Google AdSense
 *   STRIPE_SECRET_KEY, STRIPE_PAYMENT_LINK, PG_HOST…  enable "buy me a coffee"
 *                          (see scripts/coffee.js and .env.example)
 *   COFFEE_PRICE           price shown on the button (default "US$ 3"; the
 *                          real price is the one set in the Stripe Payment Link)
 *   COFFEE_PROMO           a promotion next to the price (e.g. "Black Friday");
 *                          COFFEE_PRICE_REGULAR is the usual price and
 *                          COFFEE_PROMO_UNTIL (YYYY-MM-DD) its last day
 *   TRUST_PROXY            "true" behind a reverse proxy: the client IP for
 *                          rate limiting comes from X-Forwarded-For
 *   ADMIN_PASSWORD         enables /admin (Iconlibrary review and bug
 *                          reports), HTTP Basic auth
 *   MODERATION_TOKEN       enables /api/moderation/… for an automated
 *                          moderator (n8n): list pending icons, PNG previews,
 *                          approve or reject — nothing else. At least 32
 *                          characters (openssl rand -hex 32). The same token
 *                          lets the daily synonym agent read the searches
 *                          with no results and send candidates
 *                          (scripts/synonymLearning.js).
 *   INDEXNOW_KEY           with SITE_URL, serves /<key>.txt and, a minute
 *                          after each start, sends the pages changed in the
 *                          last 7 days (page-dates.json) to IndexNow
 *                          (Bing, Yandex…). 8–128 letters, digits or dashes
 *                          (openssl rand -hex 16); see scripts/indexnow.js
 *   GITHUB_OAUTH_ID/SECRET, GOOGLE_OAUTH_ID/SECRET, MICROSOFT_OAUTH_ID/SECRET
 *                          optional logins that fill in name and photo of a
 *                          supporter review (scripts/oauth.js)
 *
 * With PG_HOST set, the migrations in migrations/ are applied on start-up
 * (scripts/db.js), and Iconlibrary, supporter reviews and the bug report form
 * are on.
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const crypto = require("crypto");
const { CoffeeError, coffeeFromEnv } = require("./coffee");
const { IconlibraryError, createIconlibrary, postgresStore: iconlibraryStore } = require("./iconlibrary");
const { ReportError, createReports, postgresStore: reportsStore } = require("./reports");
const { ReviewError, createReviews, postgresStore: reviewsStore, avatarPng, MAX_COMMENT, MIN_COMMENT, MAX_NAME } = require("./reviews");
const { configured: oauthConfigured, createOAuth } = require("./oauth");
const { createResponseCache } = require("./cache");
const { createSearchMisses, postgresStore: searchMissesStore } = require("./searchMisses");
const { LANGS: SYNONYM_LANGS, SynonymError, createSynonymLearning, postgresStore: synonymsStore, readDictionary } = require("./synonymLearning");
const { createIconIndex } = require("./iconIndex");
const { createCatalog, styleFromQuery, importPublic } = require("./catalog");
const { ENFORCED: CSP_ENFORCED, PAGES_REPORT_ONLY: CSP_REPORT_ONLY, createCspReports, strictPolicyFor } = require("./csp");
const { PreviewError, previewAvailable, previewSize, renderPngIsolated } = require("./preview");
const { DEFAULT: DEFAULT_LANG, dictionary, homeLang, localizeHome } = require("./homeLang");
const { loadVersion, versionHtml } = require("./version");
const { indexNowKey, submitIndexNow, describeStatus } = require("./indexnow");

// Commit and build date, shown in the footer of every page (<!--version-->)
const VERSION = loadVersion();
const VERSION_HTML = versionHtml(VERSION);
function withVersion(html) {
  const text = Buffer.isBuffer(html) ? html.toString("utf8") : html;
  if (!text.includes("<!--version-->")) return html;
  const out = text.replace("<!--version-->", VERSION_HTML);
  return Buffer.isBuffer(html) ? Buffer.from(out) : out;
}
const { poolFromEnv, migrate, pendingMigrations, checkDatabase } = require("./db");

const ROOT = path.resolve(__dirname, "..", "public");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};
// Worth compressing: text formats above ~1 KB
const COMPRESSIBLE = new Set([".html", ".css", ".js", ".json", ".svg", ".txt", ".xml"]);
const MIN_GZIP = 1024;
// Code and text that change with each deploy (see Cache-Control below)
const REVALIDATE = new Set([".html", ".js", ".css", ".json", ".txt", ".xml"]);

// Pages listed in the sitemap: the main page in each language (?lang=) and
// every text page (about.html, about.pt-BR.html…), read from public/
function sitemapPages() {
  const files = fs.readdirSync(ROOT).filter((f) => /^(guide|about|privacy|license|articles|lucide-icons|tabler-icons|phosphor-icons|heroicons|iconoir|remix-icon|simple-icons|fluent-emoji|animated-icons|feather-icons|bootstrap-icons|emoji-icons|lgpd-icon|local-llm-coding|react-svg-icons|svg-editor)(\.[\w-]+)?\.html$/.test(f)).sort();
  const langs = files.map((f) => f.match(/^about\.([\w-]+)\.html$/)?.[1]).filter(Boolean);
  return ["/", ...langs.map((l) => `/?lang=${l}`), ...files.map((f) => `/${f}`)];
}

// When each page's content last changed (YYYY-MM-DD), written by
// `npm run pages` into public/json/page-dates.json from the page's <main>. The
// home ("/" and every "/?lang=") uses the date of index.html. {} when the file
// is missing or unreadable: no <lastmod>, and IndexNow sends everything.
function pageDates() {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(ROOT, "json", "page-dates.json"), "utf8"));
    const dates = {};
    for (const [file, entry] of Object.entries(raw))
      if (/^\d{4}-\d{2}-\d{2}$/.test(entry?.date || "")) dates[file] = entry.date;
    return dates;
  } catch {
    return {};
  }
}
const dateOfPage = (page, dates) =>
  page === "/" || page.startsWith("/?") ? dates["index.html"] : dates[page.slice(1)];

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "SAMEORIGIN",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  // Rules no third party relies on (scripts/csp.js); the full list is in
  // report-only mode on the pages, see send()
  "Content-Security-Policy": CSP_ENFORCED,
};

function siteUrl(req) {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/+$/, "");
  const proto = (req.headers["x-forwarded-proto"] || "http").split(",")[0].trim();
  return `${proto}://${req.headers.host || "localhost"}`;
}

// Generated on the fly: they depend on the public address / the AdSense ID
const DYNAMIC = {
  "/robots.txt": (req) => [
    "text/plain; charset=utf-8",
    `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl(req)}/sitemap.xml\n`,
  ],
  "/sitemap.xml": (req) => {
    const dates = pageDates();
    return [
      "application/xml; charset=utf-8",
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapPages().map((page) => {
        const date = dateOfPage(page, dates);
        const loc = `${siteUrl(req)}${page}`.replace(/&/g, "&amp;");
        return `  <url><loc>${loc}</loc>${date ? `<lastmod>${date}</lastmod>` : ""}</url>`;
      }).join("\n")}\n</urlset>\n`,
    ];
  },
  "/ads.txt": () => {
    const id = (process.env.ADSENSE_PUBLISHER_ID || "").replace(/^ca-/, "");
    if (!/^pub-\d+$/.test(id)) return null;
    return [
      "text/plain; charset=utf-8",
      `google.com, ${id}, DIRECT, f08c47fec0942fa0\n`,
    ];
  },
};

// Compressed copies, kept while the file does not change
const gzipCache = new Map();
// Main page per language: { etag, body, gzip }, rebuilt when index.html changes
const homeCache = new Map();

function serveHomeInLanguage(req, res, lang) {
  const file = path.join(ROOT, "index.html");
  fs.stat(file, async (err, stat) => {
    if (err) return sendText(req, res, 404, "Not found");
    const versionTag = VERSION.commit ? `-${VERSION.commit.slice(0, 7)}` : "";
    const etag = `W/"${stat.size.toString(16)}-${stat.mtimeMs.toString(16)}${versionTag}-${lang}"`;
    const headers = {
      "Content-Type": TYPES[".html"],
      "Content-Language": lang,
      ETag: etag,
      "Cache-Control": "no-cache",
      Vary: "Accept-Encoding",
    };
    if (req.headers["if-none-match"] === etag) return send(req, res, 304, headers);
    try {
      let cached = homeCache.get(lang);
      if (!cached || cached.etag !== etag) {
        const [html, dict, en] = await Promise.all([fs.promises.readFile(file, "utf8"), dictionary(lang), dictionary(DEFAULT_LANG)]);
        const body = Buffer.from(withVersion(localizeHome(html, lang, dict, en)));
        cached = { etag, body, gzip: zlib.gzipSync(body) };
        homeCache.set(lang, cached);
      }
      const gzip = /\bgzip\b/.test(req.headers["accept-encoding"] || "");
      const data = gzip ? cached.gzip : cached.body;
      if (gzip) headers["Content-Encoding"] = "gzip";
      headers["Content-Length"] = data.length;
      send(req, res, 200, headers, data);
    } catch (error) {
      // Without the dictionary the page still works: it goes out as is and
      // the browser translates it, as before
      console.error("[home]", error);
      fs.readFile(file, (readError, data) => {
        if (readError) return sendText(req, res, 500, "Internal server error");
        send(req, res, 200, { "Content-Type": TYPES[".html"], "Cache-Control": "no-cache" }, data);
      });
    }
  });
}

function send(req, res, status, headers, body) {
  // Pages also carry the full policy in report-only mode, unless the route
  // sets its own (the strict one on /admin)
  const html = String(headers?.["Content-Type"] ?? "").startsWith("text/html");
  const extra = html && !headers["Content-Security-Policy"]
    ? { "Content-Security-Policy-Report-Only": CSP_REPORT_ONLY, "Reporting-Endpoints": 'csp="/api/csp-report"' }
    : {};
  res.writeHead(status, { ...SECURITY_HEADERS, ...extra, ...headers });
  res.end(req.method === "HEAD" ? undefined : body);
}

function sendText(req, res, status, text) {
  send(req, res, status, { "Content-Type": "text/plain; charset=utf-8" }, text);
}

// ── API ───────────────────────────────────────────────────────────────────
const MAX_BODY = 4096;
// An icon submission carries the SVG (up to 20 KB)
const MAX_BODY_ICON = 32768;
// A bug report: up to 2000 characters (some take 3 bytes) plus the browser
const MAX_BODY_REPORT = 16384;
// A review: the comment plus a photo the page already shrank (base64)
const MAX_BODY_REVIEW = 640 * 1024;
// Per IP, in a 15-minute window: guessing supporter codes and the admin
// password stays impractical
const LIMITS = {
  "/api/coffee/claim": 10,
  "/api/coffee/redeem": 30,
  "/api/iconlibrary/icons": 20,
  "/api/reports": 5,
  "/api/reviews": 15,
  "/api/reviews/auth": 20,
  "/api/search-misses": 40,
  "/api/csp-report": 60,
  // The public API for assistants and programs (scripts/catalog.js)
  "/api/search": 600,
  "/icon": 3000,
  admin: 30,
};
const WINDOW = 15 * 60 * 1000;

// Errors from pg carry the failing row in err.detail (a supporter code, a
// comment…): the log gets only what identifies the problem
function logError(tag, err) {
  if (err && typeof err === "object" && ("detail" in err || "where" in err))
    console.error(tag, err.code || "", err.constraint || "", err.message);
  else console.error(tag, err);
}

// A cached list (scripts/cache.js): 304 when the browser has this version,
// gzip when it accepts it. Browsers and proxies may keep it for a minute.
function sendCached(req, res, entry) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "public, max-age=60",
    ETag: entry.etag,
    Vary: "Accept-Encoding",
  };
  if (req.headers["if-none-match"] === entry.etag) return send(req, res, 304, headers);
  const gzip = /\bgzip\b/.test(req.headers["accept-encoding"] || "");
  const data = gzip ? entry.gzip : entry.body;
  if (gzip) headers["Content-Encoding"] = "gzip";
  headers["Content-Length"] = data.length;
  send(req, res, 200, headers, data);
}

function sendJson(req, res, status, body) {
  send(req, res, status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, JSON.stringify(body));
}

function clientIp(req) {
  if (process.env.TRUST_PROXY === "true") {
    const forwarded = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
    if (forwarded) return forwarded;
  }
  return req.socket.remoteAddress || "?";
}

function createLimiter() {
  const hits = new Map();
  return (key, max) => {
    const now = Date.now();
    if (hits.size > 10000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
    const entry = hits.get(key);
    if (!entry || entry.reset < now) {
      hits.set(key, { count: 1, reset: now + WINDOW });
      return true;
    }
    entry.count++;
    return entry.count <= max;
  };
}

function readJson(req, max = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const parts = [];
    // Past the limit the rest is read and dropped, so the client still gets
    // a 413 answer instead of a broken connection
    req.on("data", (part) => {
      size += part.length;
      if (size <= max) parts.push(part);
    });
    req.on("end", () => {
      if (size > max) return reject(new CoffeeError(413, "too_large"));
      try {
        resolve(JSON.parse(Buffer.concat(parts).toString("utf8") || "{}"));
      } catch {
        reject(new CoffeeError(400, "bad_json"));
      }
    });
    req.on("error", reject);
  });
}

// ── Admin (/admin and /api/admin/…): HTTP Basic auth with ADMIN_PASSWORD ──
function isAdmin(req, ctx) {
  if (!ctx.adminPassword) return false;
  const [scheme, encoded] = String(req.headers.authorization || "").split(" ");
  if (scheme !== "Basic" || !encoded) return false;
  const password = Buffer.from(encoded, "base64").toString("utf8").split(":").slice(1).join(":");
  // Same-length comparison that does not leak timing
  const a = crypto.createHash("sha256").update(password).digest();
  const b = crypto.createHash("sha256").update(ctx.adminPassword).digest();
  return crypto.timingSafeEqual(a, b);
}

// Answers 401/404/429 itself and returns false when the request may not go on
function guardAdmin(req, res, ctx, json) {
  const fail = (status, body, headers = {}) => {
    if (json) send(req, res, status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers }, JSON.stringify(body));
    else send(req, res, status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...headers }, body.error);
    return false;
  };
  if (!ctx.adminPassword || !(ctx.iconlibrary || ctx.reports || ctx.reviews || ctx.searchMisses || ctx.synonyms || ctx.coffee?.admin)) return fail(404, { error: "not_found" });
  if (isAdmin(req, ctx)) {
    // Every change must come from the /admin page itself (see fromAdminPage)
    if (req.method !== "GET" && req.method !== "HEAD" && !fromAdminPage(req)) return fail(403, { error: "cross_site" });
    return true;
  }
  if (!ctx.limit(`admin ${clientIp(req)}`, LIMITS.admin)) return fail(429, { error: "too_many" });
  return fail(401, { error: "unauthorized" }, { "WWW-Authenticate": 'Basic realm="Icon Library admin", charset="UTF-8"' });
}

// ── Moderation API (/api/moderation/…): Bearer MODERATION_TOKEN ──────────
// For an automated moderator. It can only see what is pending (icons and
// supporter reviews), render previews, approve or reject, and delete what
// never went live — it cannot delete anything approved, undo a decision or
// read the bug reports, so a leaked token does limited harm.
function isModerator(req, ctx) {
  if (!ctx.moderationToken) return false;
  const [scheme, token] = String(req.headers.authorization || "").split(" ");
  if (scheme !== "Bearer" || !token) return false;
  const a = crypto.createHash("sha256").update(token).digest();
  const b = crypto.createHash("sha256").update(ctx.moderationToken).digest();
  return crypto.timingSafeEqual(a, b);
}

async function handleModeration(req, res, url, ctx) {
  if (url.startsWith("/api/moderation/synonyms/")) return handleSynonymAgent(req, res, url, ctx);
  const { iconlibrary, reviews } = ctx;
  const deAvaliacao = url === "/api/moderation/reviews" || url.startsWith("/api/moderation/reviews/");
  if (!ctx.moderationToken || !(deAvaliacao ? reviews : iconlibrary)) return sendJson(req, res, 404, { error: "not_found" });
  if (!isModerator(req, ctx)) {
    if (!ctx.limit(`admin ${clientIp(req)}`, LIMITS.admin)) return sendJson(req, res, 429, { error: "too_many" });
    res.setHeader("WWW-Authenticate", 'Bearer realm="Icon Library moderation"');
    return sendJson(req, res, 401, { error: "unauthorized" });
  }
  const fail = (err) => {
    if (err instanceof IconlibraryError || err instanceof CoffeeError || err instanceof ReviewError)
      return sendJson(req, res, err.status, { error: err.code, ...(err.extra || {}) });
    logError("[moderation]", err);
    sendJson(req, res, 500, { error: "server" });
  };
  try {
    // Supporter reviews waiting (new ones and edits of approved ones), with
    // the photo; approve, reject, or delete one that never went live
    if (deAvaliacao) {
      if (url === "/api/moderation/reviews") {
        if (req.method !== "GET") return sendJson(req, res, 405, { error: "method" });
        return sendJson(req, res, 200, { reviews: await reviews.queue() });
      }
      const foto = /^\/api\/moderation\/reviews\/(\d+)\/avatar\.png$/.exec(url);
      if (foto) {
        if (req.method !== "GET" && req.method !== "HEAD") return sendJson(req, res, 405, { error: "method" });
        return sendAvatar(req, res, await reviews.avatar(foto[1], { pending: true }), "no-store");
      }
      const m = /^\/api\/moderation\/reviews\/(\d+)\/(approve|reject|delete)$/.exec(url);
      if (!m) return sendJson(req, res, 404, { error: "not_found" });
      if (req.method !== "POST") return sendJson(req, res, 405, { error: "method" });
      const body = await readJson(req);
      return sendJson(req, res, 200, await reviews.decide(m[1], m[2], { note: body.note, seen: body.submittedAt, onlyPending: true }));
    }
    // Everything waiting, oldest first: new or edited icons (kind "icon") and
    // edits of approved icons (kind "revision", with the live version in
    // "current"). submittedAt changes with each edit, so an automated
    // moderator knows an icon it already judged needs another look.
    if (url === "/api/moderation/icons") {
      if (req.method !== "GET") return sendJson(req, res, 405, { error: "method" });
      const icons = (await iconlibrary.queue()).map((i) => ({
        ...i,
        preview: `/api/moderation/icons/${i.id}/preview.png`,
      }));
      return sendJson(req, res, 200, { icons });
    }
    const imagem = /^\/api\/moderation\/icons\/(\d+)\/preview\.png$/.exec(url);
    if (imagem) {
      if (req.method !== "GET" && req.method !== "HEAD") return sendJson(req, res, 405, { error: "method" });
      if (!previewAvailable()) return sendJson(req, res, 503, { error: "preview_unavailable" });
      const icon = await iconlibrary.get(imagem[1]);
      const size = previewSize(new URL(req.url, "http://localhost").searchParams.get("size"));
      // What is waiting for a decision: the edit, when there is one
      // In a worker with a time limit: a slow drawing never stops the site
      let png;
      try {
        png = await renderPngIsolated(iconlibrary.pendingSvg(icon), size);
      } catch (err) {
        if (err instanceof PreviewError) return sendJson(req, res, 503, { error: err.code });
        throw err;
      }
      return send(req, res, 200, { "Content-Type": "image/png", "Cache-Control": "no-store", "Content-Length": png.length }, png);
    }
    const decisao = /^\/api\/moderation\/icons\/(\d+)\/(approve|reject|delete)$/.exec(url);
    if (decisao) {
      if (req.method !== "POST") return sendJson(req, res, 405, { error: "method" });
      const body = await readJson(req);
      // Only what is waiting (the icon or its edit): an automated moderator
      // never undoes a human decision. Delete only what never went live.
      // submittedAt (optional): the version the moderator saw — 409
      // "changed" if the author edited it since (Telegram buttons send it)
      return sendJson(req, res, 200, await iconlibrary.decidePending(decisao[1], decisao[2], body.note, body.submittedAt));
    }
    return sendJson(req, res, 404, { error: "not_found" });
  } catch (err) {
    return fail(err);
  }
}

// A change sent by the /admin page itself (guardAdmin requires it for every
// write under /admin and /api/admin/). The browser sends the Basic
// credentials to any site that posts here, so a write must come as JSON
// (a cross-site form cannot send that without a CORS preflight, which this
// server never answers) and, when the browser says where it came from, from
// this same origin
function fromAdminPage(req) {
  if (!/^application\/json\b/i.test(req.headers["content-type"] || "")) return false;
  const site = req.headers["sec-fetch-site"];
  if (site && site !== "same-origin") return false;
  const origin = req.headers.origin;
  if (origin) {
    try {
      if (new URL(origin).host !== req.headers.host) return false;
    } catch {
      return false;
    }
  }
  return true;
}

// /admin → Café: the Stripe link, the accepted link ids, the price and the
// promotion, saved in the database so a new price needs no deploy
//   GET  /api/admin/coffee          what is in use, where it comes from, Stripe's price
//   POST /api/admin/coffee          { link, linkIds, price, autoPrice, promo? } → saved
//   POST /api/admin/coffee/reset    back to stack.env
async function handleCoffeeAdmin(req, res, url, ctx) {
  if (!ctx.coffee?.admin) return sendJson(req, res, 404, { error: "not_found" });
  if (!guardAdmin(req, res, ctx, true)) return;
  try {
    if (url === "/api/admin/coffee" && (req.method === "GET" || req.method === "HEAD"))
      return sendJson(req, res, 200, await ctx.coffee.admin.get());
    if (url !== "/api/admin/coffee" && url !== "/api/admin/coffee/reset") return sendJson(req, res, 404, { error: "not_found" });
    if (req.method !== "POST") return sendJson(req, res, 405, { error: "method" });
    if (url === "/api/admin/coffee/reset") {
      const result = await ctx.coffee.admin.reset();
      console.log("[coffee] settings reset to stack.env from /admin");
      return sendJson(req, res, 200, result);
    }
    const result = await ctx.coffee.admin.save(await readJson(req));
    console.log(`[coffee] settings saved from /admin: link ids ${result.settings.linkIds.join(", ")}`);
    return sendJson(req, res, 200, result);
  } catch (err) {
    if (err instanceof CoffeeError) return sendJson(req, res, err.status, { error: err.code });
    logError("[coffee admin]", err);
    return sendJson(req, res, 500, { error: "server" });
  }
}

function serveAdminPage(req, res, ctx) {
  if (!guardAdmin(req, res, ctx, false)) return;
  fs.readFile(path.join(__dirname, "admin.html"), (err, data) => {
    if (err) return sendText(req, res, 500, "Admin page missing");
    // Strict policy: only the page's own inline script and style, by hash
    send(req, res, 200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "Content-Security-Policy": strictPolicyFor(data) }, data);
  });
}

async function handleIconlibrary(req, res, url, ctx) {
  const { iconlibrary } = ctx;
  const fail = (err, tag) => {
    if (err instanceof IconlibraryError || err instanceof CoffeeError)
      return sendJson(req, res, err.status, { error: err.code, ...(err.extra || {}) });
    logError(tag, err);
    sendJson(req, res, 500, { error: "server" });
  };

  if (url === "/api/iconlibrary/config") {
    return sendJson(req, res, 200, iconlibrary ? iconlibrary.config() : { enabled: false });
  }
  if (url === "/api/iconlibrary/icons") {
    if (req.method === "GET" || req.method === "HEAD") {
      if (!iconlibrary) return sendJson(req, res, 200, { enabled: false, icons: [] });
      try {
        return sendCached(req, res, await ctx.cache.get("icons", async () => ({ enabled: true, icons: await iconlibrary.list() })));
      } catch (err) {
        return fail(err, "[iconlibrary]");
      }
    }
    if (req.method !== "POST") return sendJson(req, res, 405, { error: "method" });
    if (!iconlibrary) return sendJson(req, res, 503, { error: "disabled" });
    if (!ctx.limit(`${url} ${clientIp(req)}`, LIMITS[url])) return sendJson(req, res, 429, { error: "too_many" });
    try {
      const result = await iconlibrary.submit(await readJson(req, MAX_BODY_ICON));
      return sendJson(req, res, 201, result);
    } catch (err) {
      return fail(err, "[iconlibrary]");
    }
  }

  // The author's own icons, by the supporter code that published them:
  //   POST /api/iconlibrary/mine            { code }  → { icons }
  //   POST /api/iconlibrary/icons/:id/edit  { code, name, categories, author, svg, license }
  // POST also for the list: the code goes in the body, never in the address
  const edicao = /^\/api\/iconlibrary\/icons\/(\d+)\/edit$/.exec(url);
  if (url === "/api/iconlibrary/mine" || edicao) {
    if (req.method !== "POST") return sendJson(req, res, 405, { error: "method" });
    if (!iconlibrary) return sendJson(req, res, 503, { error: "disabled" });
    // Same limit as submitting: guessing codes here is as slow as there
    if (!ctx.limit(`/api/iconlibrary/icons ${clientIp(req)}`, LIMITS["/api/iconlibrary/icons"]))
      return sendJson(req, res, 429, { error: "too_many" });
    try {
      if (!edicao) {
        const body = await readJson(req);
        return sendJson(req, res, 200, { icons: await iconlibrary.mine(body.code) });
      }
      return sendJson(req, res, 200, await iconlibrary.edit(edicao[1], await readJson(req, MAX_BODY_ICON)));
    } catch (err) {
      return fail(err, "[iconlibrary]");
    }
  }

  // Review: GET /api/admin/icons?status=pending
  //         POST /api/admin/icons/:id/(approve|reject|delete)  { note? }
  if (url === "/api/admin/icons" || url.startsWith("/api/admin/icons/")) {
    if (!guardAdmin(req, res, ctx, true)) return;
    if (!iconlibrary) return sendJson(req, res, 404, { error: "not_found" });
    try {
      if (url === "/api/admin/icons") {
        if (req.method !== "GET") return sendJson(req, res, 405, { error: "method" });
        const status = new URL(req.url, "http://localhost").searchParams.get("status") || "pending";
        return sendJson(req, res, 200, { icons: await iconlibrary.review(status) });
      }
      // An approved icon's pending edit: POST /api/admin/icons/:id/revision/(approve|reject)
      const revisao = /^\/api\/admin\/icons\/(\d+)\/revision\/(approve|reject)$/.exec(url);
      if (revisao) {
        if (req.method !== "POST") return sendJson(req, res, 405, { error: "method" });
        await readJson(req);
        return sendJson(req, res, 200, await iconlibrary.decideRevision(revisao[1], revisao[2]));
      }
      const m = /^\/api\/admin\/icons\/(\d+)\/(approve|reject|delete)$/.exec(url);
      if (!m) return sendJson(req, res, 404, { error: "not_found" });
      if (req.method !== "POST") return sendJson(req, res, 405, { error: "method" });
      const body = await readJson(req);
      return sendJson(req, res, 200, await iconlibrary.decide(m[1], m[2], body.note));
    } catch (err) {
      return fail(err, "[admin]");
    }
  }
  return null;
}

// Bug reports: GET /api/reports/config, POST /api/reports { message, email?, … }
// Admin:       GET /api/admin/reports?status=open
//              POST /api/admin/reports/:id/(resolve|reopen|delete)
async function handleReports(req, res, url, ctx) {
  const { reports } = ctx;
  const fail = (err) => {
    if (err instanceof ReportError || err instanceof CoffeeError)
      return sendJson(req, res, err.status, { error: err.code });
    logError("[reports]", err);
    sendJson(req, res, 500, { error: "server" });
  };

  if (url === "/api/reports/config") {
    if (req.method !== "GET" && req.method !== "HEAD") return sendJson(req, res, 405, { error: "method" });
    return sendJson(req, res, 200, reports ? reports.config() : { enabled: false });
  }
  if (url === "/api/reports") {
    if (req.method !== "POST") return sendJson(req, res, 405, { error: "method" });
    if (!reports) return sendJson(req, res, 503, { error: "disabled" });
    if (!ctx.limit(`${url} ${clientIp(req)}`, LIMITS[url])) return sendJson(req, res, 429, { error: "too_many" });
    try {
      return sendJson(req, res, 201, await reports.submit(await readJson(req, MAX_BODY_REPORT)));
    } catch (err) {
      return fail(err);
    }
  }
  if (url === "/api/admin/reports" || url.startsWith("/api/admin/reports/")) {
    if (!guardAdmin(req, res, ctx, true)) return;
    if (!reports) return sendJson(req, res, 404, { error: "not_found" });
    try {
      if (url === "/api/admin/reports") {
        if (req.method !== "GET") return sendJson(req, res, 405, { error: "method" });
        const status = new URL(req.url, "http://localhost").searchParams.get("status") || "open";
        return sendJson(req, res, 200, { reports: await reports.review(status) });
      }
      const m = /^\/api\/admin\/reports\/(\d+)\/(resolve|reopen|delete)$/.exec(url);
      if (!m) return sendJson(req, res, 404, { error: "not_found" });
      if (req.method !== "POST") return sendJson(req, res, 405, { error: "method" });
      return sendJson(req, res, 200, await reports.decide(m[1], m[2]));
    } catch (err) {
      return fail(err);
    }
  }
  return null;
}

// A review photo (PNG made on the server) or 404
function sendAvatar(req, res, png, cache) {
  if (!png) return sendJson(req, res, 404, { error: "not_found" });
  send(req, res, 200, { "Content-Type": "image/png", "Cache-Control": cache, "Content-Length": png.length }, png);
}

const REVIEW_LANGS = ["en", "es", "fr", "de", "ru", "zh-CN", "pt-BR", "ja"];

// The login for reviews is tied to the browser that started it: a random
// value in an HttpOnly cookie, only sent to /api/reviews (scripts/oauth.js)
const LOGIN_COOKIE = "il_review_login";
function loginCookie(req) {
  const m = new RegExp(`(?:^|;\\s*)${LOGIN_COOKIE}=([\\w-]{16,64})`).exec(String(req.headers.cookie || ""));
  return m ? m[1] : null;
}
function setLoginCookie(req, value) {
  const secure = siteUrl(req).startsWith("https:") ? "; Secure" : "";
  return `${LOGIN_COOKIE}=${value}; Path=/api/reviews; Max-Age=1800; HttpOnly; SameSite=Lax${secure}`;
}
const aboutPage = (lang) => (lang && lang !== "en" && REVIEW_LANGS.includes(lang) ? `/about.${lang}.html` : "/about.html");

// Supporter reviews (scripts/reviews.js), shown on the About page:
//   GET  /api/reviews/config           → { enabled, providers, … }
//   GET  /api/reviews                  → approved reviews and the average
//   POST /api/reviews                  { code, rating, comment, name, consent, photo?, ticket?, provider? }
//   POST /api/reviews/mine             { code } → the person's review, to edit
//   GET  /api/reviews/:id/avatar.png   photo of an approved review
//   GET  /api/reviews/auth/:provider   → the provider's login (scripts/oauth.js)
//   GET  /api/reviews/auth/:provider/callback → About page #review-ticket=…
//   POST /api/reviews/identity         { ticket } → name and photo for the form
// Admin:
//   GET  /api/admin/reviews?status=pending
//   GET  /api/admin/reviews/:id/avatar.png   (what is waiting)
//   POST /api/admin/reviews/:id/(approve|reject|delete)  { note? }
async function handleReviews(req, res, url, ctx) {
  const { reviews, oauth } = ctx;
  const fail = (err) => {
    if (err instanceof ReviewError || err instanceof CoffeeError)
      return sendJson(req, res, err.status, { error: err.code, ...(err.extra || {}) });
    logError("[reviews]", err);
    sendJson(req, res, 500, { error: "server" });
  };
  const query = new URL(req.url, "http://localhost").searchParams;
  const isGet = req.method === "GET" || req.method === "HEAD";
  try {
    if (url === "/api/reviews/config") {
      if (!isGet) return sendJson(req, res, 405, { error: "method" });
      if (!reviews) return sendJson(req, res, 200, { enabled: false, providers: [] });
      return sendJson(req, res, 200, {
        enabled: true,
        providers: oauth ? oauth.providers() : [],
        minComment: MIN_COMMENT,
        maxComment: MAX_COMMENT,
        maxName: MAX_NAME,
      });
    }
    if (url === "/api/reviews") {
      if (isGet) {
        if (!reviews) return sendJson(req, res, 200, { enabled: false, total: 0, average: null, reviews: [] });
        return sendCached(req, res, await ctx.cache.get("reviews", async () => ({ enabled: true, ...(await reviews.list()) })));
      }
      if (req.method !== "POST") return sendJson(req, res, 405, { error: "method" });
      if (!reviews) return sendJson(req, res, 503, { error: "disabled" });
      if (!ctx.limit(`/api/reviews ${clientIp(req)}`, LIMITS["/api/reviews"])) return sendJson(req, res, 429, { error: "too_many" });
      return sendJson(req, res, 201, await reviews.submit(await readJson(req, MAX_BODY_REVIEW), { browser: loginCookie(req) }));
    }
    if (url === "/api/reviews/mine") {
      if (req.method !== "POST") return sendJson(req, res, 405, { error: "method" });
      if (!reviews) return sendJson(req, res, 503, { error: "disabled" });
      // Same limit as sending: guessing codes here is as slow as there
      if (!ctx.limit(`/api/reviews ${clientIp(req)}`, LIMITS["/api/reviews"])) return sendJson(req, res, 429, { error: "too_many" });
      const body = await readJson(req);
      return sendJson(req, res, 200, { review: await reviews.mine(body.code) });
    }
    const foto = /^\/api\/reviews\/(\d+)\/avatar\.png$/.exec(url);
    if (foto) {
      if (!isGet) return sendJson(req, res, 405, { error: "method" });
      if (!reviews) return sendJson(req, res, 404, { error: "not_found" });
      // Short cache: a photo taken down must not linger in proxies for a day
      return sendAvatar(req, res, await reviews.avatar(foto[1]), "public, max-age=300");
    }
    if (url === "/api/reviews/identity") {
      if (req.method !== "POST") return sendJson(req, res, 405, { error: "method" });
      const body = await readJson(req);
      const id = reviews && oauth ? oauth.identity(body.ticket, loginCookie(req)) : null;
      if (!id) return sendJson(req, res, 410, { error: "login_expired" });
      return sendJson(req, res, 200, {
        provider: id.provider,
        name: id.name,
        photo: id.avatar ? `data:image/png;base64,${id.avatar.toString("base64")}` : null,
      });
    }
    const login = /^\/api\/reviews\/auth\/(github|google|microsoft)(\/callback)?$/.exec(url);
    if (login) {
      if (!isGet) return sendJson(req, res, 405, { error: "method" });
      if (!reviews || !oauth || !oauth.providers().includes(login[1])) return sendJson(req, res, 404, { error: "not_found" });
      const redirect = (location, extra = {}) =>
        send(req, res, 302, { Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", ...extra });
      if (!login[2]) {
        if (!ctx.limit(`/api/reviews/auth ${clientIp(req)}`, LIMITS["/api/reviews/auth"])) return sendJson(req, res, 429, { error: "too_many" });
        const lang = REVIEW_LANGS.includes(query.get("lang")) ? query.get("lang") : "en";
        const redirectUri = `${siteUrl(req)}/api/reviews/auth/${login[1]}/callback`;
        const browser = loginCookie(req) || oauth.newBrowser();
        return redirect(oauth.start(login[1], { redirectUri, lang, browser }), { "Set-Cookie": setLoginCookie(req, browser) });
      }
      // Back from the provider: the ticket goes in the fragment, which the
      // browser never sends to anyone, and only works with this browser's cookie
      const result = await oauth.finish(login[1], {
        code: query.get("code"),
        state: query.get("state"),
        error: query.get("error"),
        browser: loginCookie(req),
      });
      const hash = result.ticket ? `review-ticket=${result.ticket}` : `review-error=${result.error}`;
      return redirect(`${aboutPage(result.lang)}#${hash}`);
    }
    if (url === "/api/admin/reviews" || url.startsWith("/api/admin/reviews/")) {
      if (!guardAdmin(req, res, ctx, true)) return;
      if (!reviews) return sendJson(req, res, 404, { error: "not_found" });
      if (url === "/api/admin/reviews") {
        if (req.method !== "GET") return sendJson(req, res, 405, { error: "method" });
        return sendJson(req, res, 200, { reviews: await reviews.review(query.get("status") || "pending") });
      }
      const fotoAdmin = /^\/api\/admin\/reviews\/(\d+)\/avatar\.png$/.exec(url);
      if (fotoAdmin) {
        if (!isGet) return sendJson(req, res, 405, { error: "method" });
        const pendente = query.get("pending") !== "false";
        return sendAvatar(req, res, await reviews.avatar(fotoAdmin[1], { pending: pendente }), "no-store");
      }
      const m = /^\/api\/admin\/reviews\/(\d+)\/(approve|reject|delete)$/.exec(url);
      if (!m) return sendJson(req, res, 404, { error: "not_found" });
      if (req.method !== "POST") return sendJson(req, res, 405, { error: "method" });
      const body = await readJson(req);
      // submittedAt: the version shown in /admin; a newer edit answers 409
      return sendJson(req, res, 200, await reviews.decide(m[1], m[2], { note: body.note, seen: body.submittedAt }));
    }
    return sendJson(req, res, 404, { error: "not_found" });
  } catch (err) {
    return fail(err);
  }
}

// Searches with no results (scripts/searchMisses.js):
//   POST /api/search-misses { term, set, lang } → 204 (fire and forget)
//   GET  /api/admin/search-misses            → most searched first
//   POST /api/admin/search-misses/delete     { term, set }
async function handleSearchMisses(req, res, url, ctx) {
  const { searchMisses } = ctx;
  try {
    if (url === "/api/search-misses") {
      if (req.method !== "POST") return sendJson(req, res, 405, { error: "method" });
      if (!searchMisses) return send(req, res, 204, { "Cache-Control": "no-store" });
      if (!ctx.limit(`/api/search-misses ${clientIp(req)}`, LIMITS["/api/search-misses"])) return sendJson(req, res, 429, { error: "too_many" });
      await searchMisses.record(await readJson(req));
      return send(req, res, 204, { "Cache-Control": "no-store" });
    }
    if (!guardAdmin(req, res, ctx, true)) return;
    if (!searchMisses) return sendJson(req, res, 404, { error: "not_found" });
    if (url === "/api/admin/search-misses") {
      if (req.method !== "GET") return sendJson(req, res, 405, { error: "method" });
      return sendJson(req, res, 200, { misses: await searchMisses.top(new URL(req.url, "http://localhost").searchParams.get("limit")) });
    }
    if (url === "/api/admin/search-misses/delete") {
      if (req.method !== "POST") return sendJson(req, res, 405, { error: "method" });
      const body = await readJson(req);
      return sendJson(req, res, 200, await searchMisses.remove(body.term, body.set));
    }
    return sendJson(req, res, 404, { error: "not_found" });
  } catch (err) {
    if (err instanceof CoffeeError) return sendJson(req, res, err.status, { error: err.code });
    logError("[search-misses]", err);
    return sendJson(req, res, 500, { error: "server" });
  }
}

// The search that learns (scripts/synonymLearning.js):
//   GET  /api/synonyms/<lang>                      public dictionary, cached
//   GET  /api/moderation/synonyms/pending?limit=   Bearer MODERATION_TOKEN
//   POST /api/moderation/synonyms/learn  { term, lang, candidates }
//   GET  /api/admin/synonyms                       learned, newest first
//   POST /api/admin/synonyms/delete      { lang, term }
//   POST /api/admin/synonyms/edit        { lang, term, targets } (also a new word)
//   POST /api/admin/synonyms/review      { lang, term, hint } → agent's next run
// Without the database the public dictionary is the hand-written file only.
function dropSynonymCache(ctx, res) {
  const drop = () => {
    for (const lang of SYNONYM_LANGS) ctx.cache.drop(`synonyms:${lang}`);
  };
  drop();
  res.on("finish", drop);
}

function synonymFail(req, res, err) {
  if (err instanceof SynonymError || err instanceof CoffeeError) return sendJson(req, res, err.status, { error: err.code, ...(err.extra || {}) });
  logError("[synonyms]", err);
  return sendJson(req, res, 500, { error: "server" });
}

async function handleSynonyms(req, res, url, ctx) {
  const lang = /^\/api\/synonyms\/([\w-]+)$/.exec(url)?.[1];
  if (!SYNONYM_LANGS.includes(lang)) return sendJson(req, res, 404, { error: "not_found" });
  if (req.method !== "GET" && req.method !== "HEAD") return sendJson(req, res, 405, { error: "method" });
  try {
    return sendCached(req, res, await ctx.cache.get(`synonyms:${lang}`, async () => (ctx.synonyms ? ctx.synonyms.dictionary(lang) : readDictionary(lang))));
  } catch (err) {
    return synonymFail(req, res, err);
  }
}

async function handleSynonymAgent(req, res, url, ctx) {
  const { synonyms } = ctx;
  if (!ctx.moderationToken || !synonyms) return sendJson(req, res, 404, { error: "not_found" });
  if (!isModerator(req, ctx)) {
    if (!ctx.limit(`admin ${clientIp(req)}`, LIMITS.admin)) return sendJson(req, res, 429, { error: "too_many" });
    res.setHeader("WWW-Authenticate", 'Bearer realm="Icon Library moderation"');
    return sendJson(req, res, 401, { error: "unauthorized" });
  }
  try {
    if (url === "/api/moderation/synonyms/pending") {
      if (req.method !== "GET") return sendJson(req, res, 405, { error: "method" });
      return sendJson(req, res, 200, { terms: await synonyms.pending(new URL(req.url, "http://localhost").searchParams.get("limit")) });
    }
    if (url === "/api/moderation/synonyms/learn") {
      if (req.method !== "POST") return sendJson(req, res, 405, { error: "method" });
      const body = await readJson(req);
      dropSynonymCache(ctx, res);
      return sendJson(req, res, 200, await synonyms.learn(body));
    }
    return sendJson(req, res, 404, { error: "not_found" });
  } catch (err) {
    return synonymFail(req, res, err);
  }
}

async function handleSynonymAdmin(req, res, url, ctx) {
  if (!guardAdmin(req, res, ctx, true)) return;
  const { synonyms } = ctx;
  if (!synonyms) return sendJson(req, res, 404, { error: "not_found" });
  try {
    if (url === "/api/admin/synonyms") {
      if (req.method !== "GET") return sendJson(req, res, 405, { error: "method" });
      return sendJson(req, res, 200, { synonyms: await synonyms.list() });
    }
    if (url === "/api/admin/synonyms/delete") {
      if (req.method !== "POST") return sendJson(req, res, 405, { error: "method" });
      const body = await readJson(req);
      dropSynonymCache(ctx, res);
      return sendJson(req, res, 200, await synonyms.remove(body.lang, body.term));
    }
    if (url === "/api/admin/synonyms/edit" || url === "/api/admin/synonyms/review") {
      if (req.method !== "POST") return sendJson(req, res, 405, { error: "method" });
      const body = await readJson(req);
      if (url.endsWith("/review")) return sendJson(req, res, 200, await synonyms.review(body));
      dropSynonymCache(ctx, res);
      return sendJson(req, res, 200, await synonyms.edit(body));
    }
    return sendJson(req, res, 404, { error: "not_found" });
  } catch (err) {
    return synonymFail(req, res, err);
  }
}

// CSP violation reports from browsers (report-only policy): logged once per
// kind, nothing stored (scripts/csp.js)
async function handleCspReport(req, res, ctx) {
  if (req.method !== "POST") return sendJson(req, res, 405, { error: "method" });
  if (!ctx.limit(`/api/csp-report ${clientIp(req)}`, LIMITS["/api/csp-report"])) return send(req, res, 204, { "Cache-Control": "no-store" });
  try {
    ctx.csp.record(await readJson(req, 16384));
  } catch {}
  return send(req, res, 204, { "Cache-Control": "no-store" });
}

// ── Public API: search and icons for AI assistants and programs ────────────
//   GET /api/sets                        the sets, their licenses and variants
//   GET /api/search?q=&set=&style=&limit=&lang=&svg=1
//   GET /icon/<set>/<name>.svg?size=&stroke=&color=&anim=&decorative=1
// Read-only and open to any site (CORS *); described in public/llms.txt
const API_HEADERS = { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=300" };

function sendPublicJson(req, res, status, body) {
  send(req, res, status, { ...API_HEADERS, "Content-Type": "application/json; charset=utf-8" }, JSON.stringify(body));
}

function licenseOf(set) {
  const o = set?.license;
  return o ? { name: o.licenca, url: o.textoLicenca, author: o.autor, project: o.site } : null;
}

function describeIcon(item, sets, site, withSvg) {
  const set = sets[item.set];
  return {
    id: `${item.set}/${item.slug}`,
    set: item.set,
    set_label: set?.label ?? item.set,
    name: item.name,
    ...(item.variant && { variant: item.variant }),
    ...(item.animated && { animated: true }),
    tags: item.tags.slice(0, 12),
    ...(item.char ? { char: item.char } : { svg_url: `${site}/icon/${item.set}/${item.slug}.svg` }),
    ...(withSvg && item.svg && { svg: item.svg }),
    page_url: `${site}/?set=${item.set}&q=${encodeURIComponent(item.name)}`,
    // A logo with its own license (some Simple Icons) overrides the set's
    license: item.brand?.licenca ? { name: item.brand.licenca, url: item.brand.licencaUrl } : licenseOf(set),
    ...(item.author && { author: item.author }),
    // Logos: the brand stays its owner's; the drawing grants no right to it
    ...(item.brand && {
      brand: {
        title: item.brand.titulo,
        color: item.brand.cor,
        source: item.brand.fonte,
        guidelines: item.brand.diretrizes,
        notice: `${item.brand.titulo} is a trademark of its owner. Using the logo grants no right to the brand and implies no endorsement; follow the brand guidelines.`,
      },
    }),
  };
}

async function handlePublicApi(req, res, url, ctx) {
  if (req.method !== "GET" && req.method !== "HEAD") return sendJson(req, res, 405, { error: "method" });
  if (!ctx.limit(`/api/search ${clientIp(req)}`, LIMITS["/api/search"])) return sendJson(req, res, 429, { error: "too_many" });
  try {
    const { sets } = await ctx.catalog.get();
    if (url === "/api/sets")
      return sendPublicJson(req, res, 200, {
        sets: Object.values(sets).map((set) => ({ key: set.key, label: set.label, variants: set.variants, stroke: set.stroke, license: licenseOf(set) })),
      });
    const params = new URL(req.url, "http://localhost").searchParams;
    const q = params.get("q") ?? "";
    if (!q.trim()) return sendPublicJson(req, res, 400, { error: "missing_q", hint: "GET /api/search?q=house&set=lucide" });
    const wanted = (params.get("set") ?? "").split(",").map((k) => k.trim()).filter((k) => sets[k]);
    // Only a known language reaches the dictionaries (a file name per language)
    const lang = SYNONYM_LANGS.includes(params.get("lang")) ? params.get("lang") : null;
    const { total, results } = await ctx.catalog.search({ q, sets: wanted, style: params.get("style"), limit: params.get("limit"), lang });
    const site = siteUrl(req);
    const withSvg = params.get("svg") === "1" || params.get("svg") === "true";
    return sendPublicJson(req, res, 200, { query: q, total, results: results.map((item) => describeIcon(item, sets, site, withSvg)) });
  } catch (err) {
    console.error("[catalog]", err.message);
    return sendJson(req, res, 503, { error: "unavailable" });
  }
}

// /icon/<set>/<name>.svg: the icon with the style in the address. Served
// with a policy that runs nothing (no scripts, only the inline CSS of an
// animation), so even a bad upstream file could not act on this origin.
async function serveIcon(req, res, url, ctx) {
  const m = /^\/icon\/([a-z0-9-]+)\/([a-z0-9-]+)\.svg$/.exec(url);
  if (!m) return sendText(req, res, 404, "Not found");
  if (!ctx.limit(`/icon ${clientIp(req)}`, LIMITS["/icon"])) return sendText(req, res, 429, "Too many requests");
  try {
    const found = await ctx.catalog.icon(m[1], m[2]);
    if (!found?.item.svg) return sendText(req, res, 404, "Not found");
    const { aplicarEstilo } = await importPublic("svgTools.js");
    const estilo = styleFromQuery(new URL(req.url, "http://localhost").searchParams);
    if (!found.set?.stroke) estilo.traco = 2;
    const license = licenseOf(found.set);
    // Credit inside the file; "--" cannot appear inside an XML comment
    const part = (text) => String(text ?? "").replace(/-{2,}/g, "-");
    const credit = license ? `<!-- ${part(found.set.label)} · ${part(license.name)} · ${part(license.project)} -->` : "";
    const svg = aplicarEstilo(found.item.svg, estilo).replace(/^<svg\b[^>]*>/, (tag) => tag + credit);
    return send(req, res, 200, {
      ...API_HEADERS,
      "Cache-Control": "public, max-age=86400",
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:",
      "Content-Disposition": `inline; filename="${m[2]}.svg"`,
    }, svg);
  } catch (err) {
    console.error("[catalog]", err.message);
    return sendText(req, res, 503, "Icons unavailable, try again in a minute");
  }
}

async function handleApi(req, res, url, ctx) {
  if (url === "/api/csp-report") return handleCspReport(req, res, ctx);
  if (url === "/api/search" || url === "/api/sets") return handlePublicApi(req, res, url, ctx);
  // A write that may change a public list drops its cached copy, so an
  // approval or an edit shows up at once
  // (again when the answer is sent: a read in between could rebuild it from
  // the data before the write)
  if (req.method === "POST") {
    const chave = /^\/api\/(admin\/icons|moderation\/icons|iconlibrary)\b/.test(url)
      ? "icons"
      : /^\/api\/(admin\/reviews|moderation\/reviews)\b/.test(url)
        ? "reviews"
        : null;
    if (chave) {
      ctx.cache.drop(chave);
      res.on("finish", () => ctx.cache.drop(chave));
    }
  }
  // Docker's HEALTHCHECK: 503 when a database check failed at start-up (a
  // pending migration, a missing table or GRANT), so the container shows as
  // unhealthy in Portainer instead of failing quietly at the first payment
  if (url === "/api/health") {
    if (req.method !== "GET" && req.method !== "HEAD") return sendJson(req, res, 405, { error: "method" });
    return sendJson(req, res, ctx.health.ok ? 200 : 503, { ...ctx.health, version: VERSION.commit ? VERSION.commit.slice(0, 7) : null });
  }
  if (url.startsWith("/api/moderation/")) return handleModeration(req, res, url, ctx);
  if (url === "/api/admin/coffee" || url.startsWith("/api/admin/coffee/")) return handleCoffeeAdmin(req, res, url, ctx);
  if (url === "/api/search-misses" || url.startsWith("/api/admin/search-misses")) return handleSearchMisses(req, res, url, ctx);
  if (url.startsWith("/api/synonyms/")) return handleSynonyms(req, res, url, ctx);
  if (url === "/api/admin/synonyms" || url.startsWith("/api/admin/synonyms/")) return handleSynonymAdmin(req, res, url, ctx);
  if (url === "/api/reviews" || url.startsWith("/api/reviews/") || url === "/api/admin/reviews" || url.startsWith("/api/admin/reviews/"))
    return handleReviews(req, res, url, ctx);
  if (url === "/api/reports" || url.startsWith("/api/reports/") || url.startsWith("/api/admin/reports")) {
    const handled = await handleReports(req, res, url, ctx);
    if (handled !== null) return;
    return sendJson(req, res, 404, { error: "not_found" });
  }
  if (url.startsWith("/api/iconlibrary/") || url.startsWith("/api/admin/")) {
    const handled = await handleIconlibrary(req, res, url, ctx);
    if (handled !== null) return;
    return sendJson(req, res, 404, { error: "not_found" });
  }
  const { coffee } = ctx;
  if (url === "/api/coffee/config") {
    if (req.method !== "GET" && req.method !== "HEAD") return sendJson(req, res, 405, { error: "method" });
    if (!coffee) return sendJson(req, res, 200, { enabled: false });
    try {
      return sendJson(req, res, 200, await coffee.config());
    } catch (err) {
      logError("[coffee]", err);
      return sendJson(req, res, 200, { enabled: false });
    }
  }
  const actions = { "/api/coffee/redeem": "redeem", "/api/coffee/claim": "claim" };
  if (!actions[url]) return sendJson(req, res, 404, { error: "not_found" });
  if (req.method !== "POST") return sendJson(req, res, 405, { error: "method" });
  if (!coffee) return sendJson(req, res, 503, { error: "disabled" });
  if (!ctx.limit(`${url} ${clientIp(req)}`, LIMITS[url])) return sendJson(req, res, 429, { error: "too_many" });
  try {
    const body = await readJson(req);
    const result = url.endsWith("redeem") ? await coffee.redeem(body.session) : await coffee.claim(body.code);
    sendJson(req, res, 200, result);
  } catch (err) {
    if (err instanceof CoffeeError) return sendJson(req, res, err.status, { error: err.code });
    logError("[coffee]", err);
    sendJson(req, res, 500, { error: "server" });
  }
}

function handle(req, res, ctx) {
  // The API takes POST; everything else only GET/HEAD
  let caminho = "";
  try {
    caminho = new URL(req.url, "http://localhost").pathname;
  } catch {}
  if (caminho.startsWith("/api/")) {
    handleApi(req, res, caminho, ctx);
    return;
  }
  if (caminho === "/admin" || caminho === "/admin/") {
    serveAdminPage(req, res, ctx);
    return;
  }
  if (caminho.startsWith("/icon/") && (req.method === "GET" || req.method === "HEAD")) {
    serveIcon(req, res, caminho, ctx);
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    send(req, res, 405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" }, "Method not allowed");
    return;
  }

  // A malformed address (e.g. "/%E0%A4%A") makes decodeURIComponent throw
  let url;
  try {
    url = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    sendText(req, res, 400, "Bad request");
    return;
  }
  // IndexNow checks that the site is ours by reading the key at /<key>.txt
  if (ctx.indexNowKey && url === `/${ctx.indexNowKey}.txt`) {
    send(req, res, 200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache" }, ctx.indexNowKey);
    return;
  }

  // Main page in another language (/?lang=pt-BR): head adjusted for search
  // engines (scripts/homeLang.js)
  if (url === "/" || url === "/index.html") {
    const lang = homeLang(new URL(req.url, "http://localhost").searchParams.get("lang"));
    if (lang && lang !== DEFAULT_LANG) {
      serveHomeInLanguage(req, res, lang);
      return;
    }
  }

  const dynamic = DYNAMIC[url]?.(req);
  if (dynamic) {
    const [type, body] = dynamic;
    send(req, res, 200, { "Content-Type": type, "Cache-Control": "public, max-age=3600" }, body);
    return;
  }

  const file = path.join(ROOT, url.endsWith("/") ? url + "index.html" : url);
  // Never serve anything outside the public folder
  if (!file.startsWith(ROOT + path.sep) || url.includes("\0")) {
    sendText(req, res, 403, "Forbidden");
    return;
  }

  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) {
      sendText(req, res, 404, "Not found");
      return;
    }
    const ext = path.extname(file);
    // Pages carry the version in the footer: a new commit is a new ETag even
    // when the file itself did not change
    const versionTag = ext === ".html" && VERSION.commit ? `-${VERSION.commit.slice(0, 7)}` : "";
    const etag = `W/"${stat.size.toString(16)}-${stat.mtimeMs.toString(16)}${versionTag}"`;
    const headers = {
      "Content-Type": TYPES[ext] || "application/octet-stream",
      ETag: etag,
      // Pages, scripts, styles and data are revalidated on every visit — a
      // quick 304 thanks to the ETag — so a deploy shows up at once and the
      // page never runs with scripts from the previous version. Images may be
      // reused for a day.
      "Cache-Control": REVALIDATE.has(ext) ? "no-cache" : "public, max-age=86400",
    };

    if (req.headers["if-none-match"] === etag) {
      send(req, res, 304, headers);
      return;
    }

    fs.readFile(file, (err, data) => {
      if (err) {
        sendText(req, res, 404, "Not found");
        return;
      }
      if (ext === ".html") data = withVersion(data);
      const gzip =
        COMPRESSIBLE.has(ext) &&
        data.length >= MIN_GZIP &&
        /\bgzip\b/.test(req.headers["accept-encoding"] || "");
      if (COMPRESSIBLE.has(ext)) headers.Vary = "Accept-Encoding";
      if (gzip) {
        let cached = gzipCache.get(file);
        if (!cached || cached.etag !== etag) {
          cached = { etag, body: zlib.gzipSync(data) };
          gzipCache.set(file, cached);
        }
        headers["Content-Encoding"] = "gzip";
        data = cached.body;
      }
      headers["Content-Length"] = data.length;
      send(req, res, 200, headers, data);
    });
  });
}

// coffee: scripts/coffee.js service; iconlibrary: scripts/iconlibrary.js
// service; reports: scripts/reports.js service; adminPassword: enables
// /admin; indexNowKey: serves /<key>.txt; reviews: scripts/reviews.js and
// oauth: scripts/oauth.js (logins for reviews). Each null/empty = feature off.
// health: the start-up checks, for /api/health (default: healthy, no database).
function createServer({ coffee = null, iconlibrary = null, reports = null, reviews = null, oauth = null, searchMisses = null, synonyms = null, adminPassword = "", moderationToken = "", indexNowKey = "", health = null, catalog = null } = {}) {
  const ctx = {
    coffee, iconlibrary, reports, reviews, oauth, searchMisses, synonyms, adminPassword, moderationToken, indexNowKey, limit: createLimiter(),
    // Built on the first request to /api/search or /icon/ (scripts/catalog.js)
    catalog: catalog ?? createCatalog({
      community: async () => (iconlibrary ? iconlibrary.list() : []),
      dictionary: async (lang) => (synonyms ? synonyms.dictionary(lang) : readDictionary(lang)),
    }),
    cache: createResponseCache(),
    csp: createCspReports(),
    health: { ok: true, database: "off", pendingMigrations: [], ...health, coffee: Boolean(coffee), iconlibrary: Boolean(iconlibrary), reports: Boolean(reports), reviews: Boolean(reviews), searchMisses: Boolean(searchMisses), synonyms: Boolean(synonyms) },
  };
  return http.createServer((req, res) => {
    try {
      handle(req, res, ctx);
    } catch (err) {
      // Last line of defense: one bad request must not take the site down
      console.error(err);
      if (!res.headersSent) sendText(req, res, 500, "Internal server error");
      else res.destroy();
    }
  });
}

// The full address of every page in the sitemap
function sitemapUrls(site) {
  return sitemapPages().map((page) => `${site}${page}`);
}

// What IndexNow gets after a start: only the pages whose content changed in
// the last `days` days, since IndexNow asks for changed addresses and the
// same 72 on every deploy only teaches Bing to ignore them. Without
// page-dates.json, every page (the old behaviour).
const INDEXNOW_DAYS = 7;
function changedUrls(site, { days = INDEXNOW_DAYS, now = new Date(), dates = pageDates() } = {}) {
  if (!Object.keys(dates).length) return sitemapUrls(site);
  const since = new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
  return sitemapPages()
    .filter((page) => (dateOfPage(page, dates) || "9999-12-31") >= since)
    .map((page) => `${site}${page}`);
}

module.exports = { createServer, sitemapUrls, changedUrls };

if (require.main === module) {
  const PORT = Number(process.env.PORT) || 8080;
  // Inside a container the server must listen on all interfaces (HOST=0.0.0.0)
  const HOST = process.env.HOST || "localhost";
  (async () => {
    // Database features (coffee, Iconlibrary) need the migrations applied;
    // if that fails, the site still runs without them
    let pool = poolFromEnv();
    // PG_MIGRATE=false: the application user only reads and writes; the
    // database owner applies the migrations (npm run migrate)
    // What /api/health reports; ok turns false on every database problem below
    const health = { ok: true, database: pool ? "connected" : "off", pendingMigrations: [] };
    const problem = (message) => {
      console.error(`[db] ${message}`);
      health.ok = false;
      health.database = "error";
    };
    if (pool && process.env.PG_MIGRATE !== "false") {
      try {
        await migrate(pool);
      } catch (err) {
        problem(`${err.message} — coffee, Iconlibrary and bug reports are off`);
        pool = null;
      }
    }
    // A migration not applied (PG_MIGRATE=false: applied by hand) means the
    // code may query a table or column that is not there. Fail closed: with
    // the features off nobody pays for a coffee the site cannot deliver
    if (pool) {
      try {
        const pending = await pendingMigrations(pool);
        if (pending.length) {
          health.pendingMigrations = pending;
          problem(`PENDING MIGRATIONS: ${pending.join(", ")} — apply them with the owner role (npm run migrate) — coffee, Iconlibrary and bug reports are off`);
          pool = null;
        }
      } catch (err) {
        problem(`cannot read schema_migrations: ${err.message} — coffee, Iconlibrary and bug reports are off`);
        pool = null;
      }
    }
    // Uses each feature's tables once now, as the application will: a wrong
    // password, a missing table or a missing GRANT shows up here, in the log,
    // instead of as an error 500 on the first visitor. Only that feature is off
    const usable = async (feature, off) => {
      if (!pool) return false;
      try {
        await checkDatabase(pool, feature);
        return true;
      } catch (err) {
        problem(`${err.message} — ${off}`);
        return false;
      }
    };
    const coffeeOk = await usable("coffee", "coffee and Iconlibrary are off");
    // Café settings in /admin (migration 010); without them stack.env rules
    const coffeeSettingsOk = coffeeOk && (await usable("coffeeSettings", "coffee settings in /admin are off (stack.env is used)"));
    const iconlibraryOk = coffeeOk && (await usable("iconlibrary", "Iconlibrary is off"));
    const reports = (await usable("reports", "bug reports are off")) ? createReports({ store: reportsStore(pool) }) : null;
    if (pool && health.ok) console.log("[db] connected");
    // Without PG_HOST, coffeeFromEnv explains that the database is missing
    const coffee = !process.env.PG_HOST || coffeeOk ? coffeeFromEnv(process.env, coffeeOk ? pool : null, { settings: coffeeSettingsOk }) : null;
    const iconlibrary = iconlibraryOk && coffee
      ? createIconlibrary({ store: iconlibraryStore(pool), supporter: (code) => coffee.supporter(code) })
      : null;
    // Reviews: supporters only, so they need the coffee too. The logins are
    // optional; without them everyone appears with a typed name.
    const reviewsOk = Boolean(coffee) && coffeeOk && (await usable("reviews", "supporter reviews are off"));
    const credentials = oauthConfigured(process.env);
    const oauth = reviewsOk && Object.keys(credentials).length ? createOAuth({ credentials, render: avatarPng }) : null;
    const reviews = reviewsOk
      ? createReviews({ store: reviewsStore(pool), supporter: (code) => coffee.supporter(code), identity: (ticket, browser) => oauth?.take(ticket, browser) ?? null })
      : null;
    // Searches with no results: only the database, no other feature
    const searchMisses = (await usable("searchMisses", "searches with no results are off")) ? createSearchMisses({ store: searchMissesStore(pool) }) : null;
    // Learned synonyms: on top of the searches with no results. The icon
    // index is downloaded only when the agent first sends candidates
    const synonymsOk = Boolean(searchMisses) && (await usable("synonyms", "learned synonyms are off"));
    const synonyms = synonymsOk
      ? createSynonymLearning({
          store: synonymsStore(pool),
          index: createIconIndex({ community: async () => (iconlibrary ? iconlibrary.list() : []) }),
        })
      : null;
    Object.assign(health, { coffee: Boolean(coffee), iconlibrary: Boolean(iconlibrary), reports: Boolean(reports), reviews: Boolean(reviews), searchMisses: Boolean(searchMisses), synonyms: Boolean(synonyms) });
    const adminPassword = process.env.ADMIN_PASSWORD || "";
    // A short token would be easy to guess: below 32 characters it is ignored
    let moderationToken = process.env.MODERATION_TOKEN || "";
    if (moderationToken && moderationToken.length < 32) {
      console.error("[moderation] MODERATION_TOKEN must have at least 32 characters (openssl rand -hex 32) — moderation API is off");
      moderationToken = "";
    }
    // IndexNow needs the public address too: the key file is checked there
    const indexNow = indexNowKey();
    if (process.env.INDEXNOW_KEY && !indexNow)
      console.error("[indexnow] INDEXNOW_KEY must have 8 to 128 letters, digits or dashes (openssl rand -hex 16) — IndexNow is off");
    const site = (process.env.SITE_URL || "").replace(/\/+$/, "");
    createServer({ coffee, iconlibrary, reports, reviews, oauth, searchMisses, synonyms, adminPassword, moderationToken, indexNowKey: indexNow, health }).listen(PORT, HOST, () => {
      console.log(`Icon Library running at http://localhost:${PORT}`);
      // Off because of a failed database check: point to the [db] line, not to the configuration
      const off = (reason) => (health.ok ? `off (${reason})` : "OFF (database check failed, see [db] above)");
      console.log(`Buy me a coffee: ${coffee ? "on" : off("Stripe or database not configured")}`);
      console.log(`Iconlibrary: ${iconlibrary ? "on" : off("needs the database and the coffee")}`);
      console.log(`Bug reports: ${reports ? "on" : off("needs the database")}`);
      console.log(`Supporter reviews: ${reviews ? `on, logins: ${oauth ? oauth.providers().join(", ") : "none (set *_OAUTH_ID/SECRET)"}` : off("needs the database and the coffee")}`);
      console.log(`Searches with no results: ${searchMisses ? "on" : off("needs the database")}`);
      console.log(`Learned synonyms: ${synonyms ? (moderationToken ? "on" : "dictionary on, agent off (set MODERATION_TOKEN)") : off("needs the database and migration 008")}`);
      console.log(`Admin (/admin): ${(iconlibrary || reports || reviews || searchMisses || synonyms || coffee?.admin) && adminPassword ? "on" : "off (set ADMIN_PASSWORD)"}`);
      console.log(`Version: ${VERSION.commit ? VERSION.commit.slice(0, 7) : "unknown commit"}${VERSION.built ? `, built ${VERSION.built}` : ""}`);
      console.log(`Moderation API: ${iconlibrary && moderationToken ? `on${previewAvailable() ? "" : " (no PNG previews: renderer missing)"}` : "off (set MODERATION_TOKEN)"}`);
      console.log(`IndexNow: ${indexNow && site ? `on, pages changed in the last ${INDEXNOW_DAYS} days sent in a minute` : "off (set INDEXNOW_KEY and SITE_URL)"}`);
      // A start is usually a deploy: tell the search engines once, after the
      // proxy already reaches this container and can serve the key file
      if (indexNow && site) {
        setTimeout(async () => {
          const urls = changedUrls(site);
          if (!urls.length) {
            console.log(`[indexnow] no page changed in the last ${INDEXNOW_DAYS} days, nothing sent`);
            return;
          }
          try {
            const status = await submitIndexNow({ site, key: indexNow, urls });
            console.log(`[indexnow] ${urls.length} addresses sent: ${describeStatus(status)}`);
          } catch (err) {
            console.error(`[indexnow] ${err.message}`);
          }
        }, 60_000).unref();
      }
    });
  })();
}
