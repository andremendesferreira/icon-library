"use strict";
/**
 * Every icon of every set on the server, with its SVG: the data behind the
 * public API for AI assistants and other programs (llms.txt):
 *
 *   GET /api/search?q=house&set=lucide,tabler&style=outline&limit=20&lang=pt-BR
 *   GET /icon/<set>/<name>.svg?size=32&stroke=1.5&color=%23e11d48&anim=spin
 *
 * The sets are the page's own (public/js/models/iconSets.js, read as an ES
 * module): the same packages, versions and names, so a name found here is the
 * name shown on the page. Built on the first request, kept for a day; callers
 * arriving while it is being built share the same download. A set that fails
 * to download is left out and the catalog is rebuilt sooner (10 minutes).
 */
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");

const PUBLIC = path.resolve(__dirname, "..", "public");
const DAY = 24 * 60 * 60 * 1000;
const RETRY = 10 * 60 * 1000;

// English names for the animations of public/js/models/svgTools.js
const ANIMATIONS = { spin: "girar", pulse: "pulsar", wiggle: "balancar", bounce: "quicar", draw: "desenhar" };

async function defaultFetch(url, asText) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return asText ? res.text() : res.json();
}

const importPublic = (file) => import(pathToFileURL(path.join(PUBLIC, "js", "models", file)).href);

// "arrow right" → "arrow-right": the name in the address of /icon/
// (only letters, digits and hyphens: what the /icon/ route accepts)
const slugOf = (name) =>
  String(name)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

// Bootstrap Icons: the page reads its sprite with the browser's DOMParser
function bootstrapItems(sprite, categories, tags, letterOf) {
  const items = [];
  for (const [, attrs, inner] of String(sprite).matchAll(/<symbol\b([^>]*)>([\s\S]*?)<\/symbol>/g)) {
    const id = /\bid="([^"]+)"/.exec(attrs)?.[1];
    const viewBox = /\bviewBox="([^"]+)"/.exec(attrs)?.[1];
    if (!id) continue;
    items.push({
      nome: id.replace(/-/g, " "),
      tipo: "svg",
      tags: tags?.bootstrap?.[id] ?? [],
      variante: /-fill$/.test(id) ? "preenchido" : "contorno",
      grupo: categories?.bootstrap?.[id]?.[0] || (categories ? "others" : letterOf(id)),
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="${viewBox || "0 0 16 16"}" fill="currentColor">${inner.replace(/\s*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, "")}</svg>`,
    });
  }
  return items;
}

// The page's ranking (acertoDaBusca and acertoDoSinonimo in IconModel.js):
// name equal 0, starts with 1, contains 2, keyword equal 3, keyword contains 4;
// through a dictionary term (another language) 4–7, after the direct ones
function directScore(item, term) {
  const name = item.name;
  if (name === term) return 0;
  if (name.startsWith(term)) return 1;
  if (name.includes(term)) return 2;
  if (item.tags.includes(term)) return 3;
  return item.tags.some((t) => t.includes(term)) ? 4 : null;
}

function synonymScore(item, term) {
  const name = item.name.replace(/\s+/g, "-");
  if (name === term.replace(/\s+/g, "-")) return 0;
  const parts = name.split(/[-\s]+/);
  const wanted = term.split(/[-\s]+/);
  if (wanted.every((w) => parts.includes(w))) return wanted.length > 1 ? 1 : 2;
  return item.tags.includes(term) ? 3 : null;
}

function score(item, term, extras) {
  const direct = directScore(item, term);
  if (direct !== null && direct <= 3) return direct;
  let best = null;
  for (const extra of extras) {
    const s = synonymScore(item, extra);
    if (s !== null && (best === null || s < best)) best = s;
  }
  if (best !== null) return 4 + best;
  return direct === null ? null : 8;
}

function createCatalog({ fetchSource = defaultFetch, readLocal = (rel) => JSON.parse(fs.readFileSync(path.join(PUBLIC, rel), "utf8")), community = async () => [], dictionary = async () => ({}), now = Date.now } = {}) {
  let cached = null;
  let building = null;

  async function resolve(url, defaultResponse) {
    const { endereco, opcional, resposta } = typeof url === "string" ? { endereco: url } : url;
    const asText = (resposta ?? defaultResponse) === "texto";
    try {
      if (/^https?:\/\//.test(endereco)) return await fetchSource(endereco, asText);
      if (endereco.startsWith("json/")) return readLocal(endereco);
      throw new Error(`unknown source ${endereco}`);
    } catch (err) {
      if (opcional) return undefined;
      throw err;
    }
  }

  async function build() {
    const { FONTES, ORIGENS, VARIANTES_PADRAO } = await importPublic("iconSets.js");
    const letterOf = (name) => (/^[a-z]/i.test(name) ? name[0].toUpperCase() : "#");
    const items = [];
    const sets = {};
    let failed = false;
    for (const [key, source] of Object.entries(FONTES)) {
      const variants = source.temVariantes ? (source.variantes ?? VARIANTES_PADRAO) : [];
      sets[key] = { key, label: source.rotulo, license: ORIGENS[key] ?? null, variants: variants.map((v) => v.url), stroke: Boolean(source.temTraco) };
      let built = [];
      try {
        if (key === "iconlibrary") {
          built = (await community()).map((icon) => ({ nome: icon.name, tipo: "svg", tags: icon.categories ?? [], grupo: icon.categories?.[0], autor: icon.author, svg: icon.svg }));
        } else if (key === "bootstrap") {
          const [sprite, categories, tags] = await Promise.all(source.url.map((u) => resolve(u, source.resposta)));
          built = bootstrapItems(sprite, categories, tags, letterOf);
        } else {
          const many = Array.isArray(source.url);
          const answers = await Promise.all((many ? source.url : [source.url]).map((u) => resolve(u, source.resposta)));
          built = source.montar(many ? answers : answers[0]);
        }
      } catch (err) {
        failed = true;
        console.warn(`[catalog] ${key} unavailable:`, err.message);
        continue;
      }
      const toUrl = Object.fromEntries(variants.map((v) => [v.valor, v.url]));
      for (const item of built) {
        const name = String(item.nome).toLowerCase();
        items.push({
          set: key,
          name,
          slug: item.slug ?? slugOf(name),
          variant: toUrl[item.variante] ?? null,
          tags: (item.tags ?? []).map((t) => String(t).toLowerCase()),
          group: item.grupo ?? null,
          animated: Boolean(item.animado),
          author: item.autor ?? null,
          brand: item.marca ?? null,
          ...(item.tipo === "emoji" ? { char: item.char } : { svg: item.svg }),
        });
      }
    }
    const bySlug = new Map(items.map((item) => [`${item.set}/${item.slug}`, item]));
    return { items, bySlug, sets, order: Object.keys(FONTES), until: now() + (failed ? RETRY : DAY) };
  }

  async function get() {
    if (cached && cached.until > now()) return cached;
    if (!building)
      building = build()
        .then((data) => (cached = data))
        .finally(() => {
          building = null;
        });
    return building;
  }

  return {
    get,

    // { total, results: [items] }, best first. sets: keys to search (all
    // when empty); style: a variant name (outline, filled, bold…); lang:
    // also search the English terms of that language's dictionary
    async search({ q = "", sets = [], style = null, limit = 30, lang = null } = {}) {
      const { items, order } = await get();
      const term = String(q).toLowerCase().trim().slice(0, 100);
      const max = Math.min(Math.max(Number(limit) || 30, 1), 100);
      if (!term) return { total: 0, results: [] };
      const dict = lang && lang !== "en" ? await dictionary(lang) : {};
      const extras = [...new Set([...(dict[term] ?? []), ...term.split(/\s+/).flatMap((w) => dict[w] ?? [])])].map((t) => String(t).toLowerCase());
      const wanted = new Set(sets);
      // Ties follow the page's set order, with emoji last: a program wants an
      // SVG first, and emoji has none (only the character)
      const rank = new Map(order.map((key, i) => [key, key === "emoji" ? order.length : i]));
      const found = [];
      for (const item of items) {
        if (wanted.size && !wanted.has(item.set)) continue;
        if (style && item.variant && item.variant !== style) continue;
        const s = score(item, term, extras);
        if (s !== null) found.push([s, item]);
      }
      found.sort(([a, x], [b, y]) => a - b || rank.get(x.set) - rank.get(y.set) || x.name.length - y.name.length);
      return { total: found.length, results: found.slice(0, max).map(([, item]) => item) };
    },

    async icon(set, slug) {
      const { bySlug, sets } = await get();
      const item = bySlug.get(`${set}/${slug}`);
      return item ? { item, set: sets[set] } : null;
    },
  };
}

// Query parameters of /icon/…svg, checked: anything odd falls back to the
// default instead of reaching the SVG
function styleFromQuery(params) {
  const number = (value, min, max, fallback) => {
    const n = Number(value);
    return value !== null && Number.isFinite(n) && n >= min && n <= max ? n : fallback;
  };
  const color = params.get("color");
  return {
    tamanho: Math.round(number(params.get("size"), 8, 1024, 24)),
    traco: number(params.get("stroke"), 0.25, 4, 2),
    // #rgb, #rrggbb or a color name (letters only): nothing that could close
    // the attribute
    cor: color && (/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color) || /^[a-z]{3,20}$/i.test(color)) ? color : null,
    decorativo: params.get("decorative") === "1" || params.get("decorative") === "true",
    animacao: ANIMATIONS[params.get("anim")] ?? null,
  };
}

module.exports = { ANIMATIONS, bootstrapItems, createCatalog, slugOf, styleFromQuery, importPublic };
