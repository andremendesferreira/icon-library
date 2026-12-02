"use strict";
/**
 * The main page in each language (/?lang=pt-BR, /?lang=de…), for search
 * engines. The page is translated in the browser (public/js/i18n), but a
 * crawler reads the HTML first: served as is, every ?lang= address said "the
 * official page is /" (canonical) while the hreflang links said "this is the
 * German version", and Google kept only the English one.
 *
 * So the server sets, for the language in ?lang=: <html lang>, the canonical
 * and og:url (pointing to that address), and the title and description from
 * the site's own dictionaries, and translates the body text the same way the
 * browser does (Bing reads this HTML without running the JavaScript). The
 * browser still translates the page again on load, with the same result.
 */
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");

const I18N = path.resolve(__dirname, "..", "public", "js", "i18n");
const DEFAULT = "en";

// Dictionary files: en.js, pt-BR.js, zh-CN.js… (not i18n.js or detect.js)
const LANGS = fs
  .readdirSync(I18N)
  .map((f) => /^([a-z]{2}(?:-[A-Z]{2})?)\.js$/.exec(f)?.[1])
  .filter(Boolean);

// "pt-br" or "PT-BR" in the address → "pt-BR"; anything else → null
function homeLang(value) {
  if (!value) return null;
  const wanted = String(value).toLowerCase();
  return LANGS.find((l) => l.toLowerCase() === wanted) ?? null;
}

const dictionaries = new Map();
async function dictionary(lang) {
  if (!dictionaries.has(lang)) {
    const promise = import(pathToFileURL(path.join(I18N, `${lang}.js`)).href).then((m) => m.default);
    // A failed load is tried again on the next request
    promise.catch(() => dictionaries.delete(lang));
    dictionaries.set(lang, promise);
  }
  return dictionaries.get(lang);
}

const escapeAttr = (text) =>
  String(text).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const escapeText = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// The same lookup as t() in public/js/i18n/i18n.js, without placeholders:
// the language first, then English; a plural form (an object) or a missing
// key leaves the HTML as it is
function lookup(key, dict, en) {
  const text = dict[key] ?? en[key];
  return typeof text === "string" ? text : null;
}

// Name of a text page in a language, as pagina() in public/js/i18n/detect.js
const textPage = (name, lang) => name + (lang === DEFAULT ? "" : `.${lang}`) + ".html";

// Sets one attribute inside an opening tag (replaces it or adds it at the end)
function setAttribute(tag, name, value) {
  const escaped = escapeAttr(value);
  const existing = new RegExp(`(\\s${name}=")[^"]*(")`);
  if (existing.test(tag)) return tag.replace(existing, (all, before, after) => `${before}${escaped}${after}`);
  return tag.replace(/\s*\/?>$/, (end) => ` ${name}="${escaped}"${end}`);
}

// The body translated as traduzirPagina() does in the browser, so a crawler
// that does not run JavaScript (Bing, most of the time) reads the page in its
// language and not English under a translated title:
//   data-i18n       → text of elements with no child tags
//   data-i18n-html  → inner HTML (dictionary text only, never visitor input)
//   data-i18n-attr  → placeholder, title, aria-label…
//   data-i18n-page  → link to the text page in that language
function localizeBody(html, lang, dict, en) {
  let out = html.replace(
    /(<([a-zA-Z][\w-]*)\b[^>]*\sdata-i18n="([^"]+)"[^>]*>)([^<]*)(<\/\2>)/g,
    (all, open, tagName, key, inner, close) => {
      const text = lookup(key, dict, en);
      return text === null ? all : `${open}${escapeText(text)}${close}`;
    },
  );
  out = out.replace(
    /(<([a-zA-Z][\w-]*)\b[^>]*\sdata-i18n-html="([^"]+)"[^>]*>)([\s\S]*?)(<\/\2>)/g,
    (all, open, tagName, key, inner, close) => {
      const text = lookup(key, dict, en);
      return text === null ? all : `${open}${text}${close}`;
    },
  );
  out = out.replace(/<[a-zA-Z][\w-]*\b[^>]*\sdata-i18n-attr="([^"]+)"[^>]*>/g, (tag, pairs) => {
    for (const pair of pairs.split(";")) {
      const [name, key] = pair.split(":").map((s) => s.trim());
      if (!/^[a-zA-Z][\w-]*$/.test(name ?? "") || !key) continue;
      const text = lookup(key, dict, en);
      if (text !== null) tag = setAttribute(tag, name, text);
    }
    return tag;
  });
  out = out.replace(/<a\b[^>]*\sdata-i18n-page="([^"]+)"[^>]*>/g, (tag, name) => {
    const langs = /\sdata-i18n-langs="([^"]*)"/.exec(tag)?.[1];
    const exists = !langs || langs.split(",").includes(lang);
    const hash = /\shref="[^"#]*(#[^"]*)"/.exec(tag)?.[1] ?? "";
    return setAttribute(tag, "href", textPage(name, exists ? lang : DEFAULT) + hash);
  });
  return out;
}

// The page HTML adjusted for one language: the head (lang, canonical, title,
// description) and the body text. `en` fills keys the language lacks.
function localizeHome(html, lang, dict, en = {}) {
  const title = dict["meta.title"];
  const description = dict["meta.description"];
  let out = html.replace(/<html lang="[^"]*"/, `<html lang="${lang}"`);
  // canonical and og:url: the base address + ?lang=
  out = out.replace(
    /(<link rel="canonical" href=")([^"?#]*)("[^>]*>)/,
    (all, before, base, after) => `${before}${base}?lang=${encodeURIComponent(lang)}${after}`,
  );
  out = out.replace(
    /(<meta property="og:url" content=")([^"?#]*)("[^>]*>)/,
    (all, before, base, after) => `${before}${base}?lang=${encodeURIComponent(lang)}${after}`,
  );
  if (title) {
    out = out.replace(/<title>[^<]*<\/title>/, `<title>${escapeAttr(title)}</title>`);
    out = out.replace(/(<meta property="og:title" content=")[^"]*(")/, `$1${escapeAttr(title)}$2`);
  }
  if (description) {
    out = out.replace(/(<meta\s+name="description"\s+content=")[^"]*(")/, `$1${escapeAttr(description)}$2`);
    out = out.replace(/(<meta\s+property="og:description"\s+content=")[^"]*(")/, `$1${escapeAttr(description)}$2`);
  }
  // Only the <body>: the head has its own rules above
  const start = out.indexOf("<body");
  if (start !== -1) out = out.slice(0, start) + localizeBody(out.slice(start), lang, dict, en);
  return out;
}

module.exports = { DEFAULT, LANGS, dictionary, homeLang, localizeHome };
