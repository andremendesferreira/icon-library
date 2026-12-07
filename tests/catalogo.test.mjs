// API pública para assistentes de IA e programas: /api/search, /api/sets e
// /icon/<conjunto>/<nome>.svg (scripts/catalog.js). Sem rede: os pacotes
// vêm de um fetch falso.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import catalogo from "../scripts/catalog.js";
import servidor from "../scripts/server.js";

const { createCatalog, styleFromQuery } = catalogo;

const LUCIDE = {
  house: [["path", { d: "M3 10l9-7 9 7" }]],
  "arrow-right": [["path", { d: "M5 12h14" }]],
  trash: [["path", { d: "M3 6h18" }]],
};
const PH = { width: 256, height: 256, icons: { house: { body: '<path fill="currentColor" d="M1 1"/>' }, "house-bold": { body: '<path fill="currentColor" d="M2 2"/>' } } };
const SPRITE = '<svg xmlns="http://www.w3.org/2000/svg"><symbol class="bi" viewBox="0 0 16 16" id="house-fill"><path d="M8 1"/></symbol></svg>';

// Responde pelos pedaços do endereço; o resto falha (conjunto fica de fora)
async function fetchFalso(url) {
  if (url.includes("lucide-static") && url.endsWith("icon-nodes.json")) return LUCIDE;
  if (url.includes("lucide-static") && url.endsWith("tags.json")) return { trash: ["delete", "garbage"] };
  if (url.includes("@iconify-json/ph@")) return PH;
  if (url.includes("bootstrap-icons.svg")) return SPRITE;
  throw new Error(`sem rede nos testes: ${url}`);
}

const novo = (extra = {}) => createCatalog({ fetchSource: fetchFalso, readLocal: () => ({}), ...extra });

test("catálogo: busca pelo nome, por palavra-chave e por sinônimo de outro idioma", async () => {
  const c = novo({ dictionary: async (lang) => (lang === "pt-BR" ? { casa: ["house"], lixeira: ["trash"] } : {}) });
  const { results } = await c.search({ q: "house" });
  // Nome igual primeiro; empate na ordem dos conjuntos do seletor (Bootstrap antes do Phosphor)
  assert.deepEqual(results.map((i) => `${i.set}/${i.slug}`), ["lucide/house", "phosphor/house", "bootstrap/house-fill", "phosphor/house-bold"]);
  assert.equal((await c.search({ q: "delete" })).results[0].slug, "trash", "palavra-chave do Lucide");
  assert.equal((await c.search({ q: "lixeira", lang: "pt-BR" })).results[0].slug, "trash");
  assert.equal((await c.search({ q: "lixeira" })).total, 0, "sem o idioma, sem sinônimo");
  // Conjunto e estilo (nome da variante no endereço)
  assert.deepEqual((await c.search({ q: "house", sets: ["phosphor"], style: "bold" })).results.map((i) => i.slug), ["house-bold"]);
  assert.equal((await c.search({ q: "house", limit: 1 })).results.length, 1);
  assert.equal((await c.search({ q: "  " })).total, 0);
});

test("catálogo: ícone pelo nome do endereço, com o SVG do conjunto; conjunto que falhou fica de fora", async () => {
  const c = novo();
  const { item, set } = await c.icon("phosphor", "house-bold");
  assert.match(item.svg, /viewBox="0 0 256 256"/);
  assert.equal(item.variant, "bold");
  assert.equal(set.license.licenca, "MIT");
  assert.match((await c.icon("bootstrap", "house-fill")).item.svg, /^<svg[^>]*viewBox="0 0 16 16"[^>]*><path d="M8 1"\/><\/svg>$/);
  assert.equal(await c.icon("heroicons", "home"), null, "sem rede: Heroicons não veio");
  assert.equal(await c.icon("lucide", "nada"), null);
});

test("estilo pelo endereço: números e cores fora do esperado voltam ao padrão", () => {
  const ok = styleFromQuery(new URLSearchParams("size=48&stroke=1.5&color=%23e11d48&anim=spin&decorative=1"));
  assert.deepEqual(ok, { tamanho: 48, traco: 1.5, cor: "#e11d48", decorativo: true, animacao: "girar" });
  const ruim = styleFromQuery(new URLSearchParams('size=99999&stroke=abc&color="><script>&anim=explode'));
  assert.deepEqual(ruim, { tamanho: 24, traco: 2, cor: null, decorativo: false, animacao: null });
  assert.equal(styleFromQuery(new URLSearchParams("color=red")).cor, "red");
});

let instancia;
let base;
before(async () => {
  instancia = servidor.createServer({ catalog: novo() });
  await new Promise((resolve) => instancia.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${instancia.address().port}`;
});
after(() => instancia.close());

const pedir = (caminho) =>
  new Promise((resolve, reject) => {
    http.get(base + caminho, (res) => {
      let corpo = "";
      res.on("data", (d) => (corpo += d));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, corpo }));
    }).on("error", reject);
  });

test("API: /api/search devolve endereços, licença e (com svg=1) o SVG; aberta a qualquer site", async () => {
  const res = await pedir("/api/search?q=house&set=lucide,phosphor&limit=2&svg=1");
  assert.equal(res.status, 200);
  assert.equal(res.headers["access-control-allow-origin"], "*");
  const dados = JSON.parse(res.corpo);
  assert.equal(dados.total, 3);
  const [primeiro] = dados.results;
  assert.equal(primeiro.id, "lucide/house");
  assert.match(primeiro.svg_url, /\/icon\/lucide\/house\.svg$/);
  assert.match(primeiro.page_url, /\/\?set=lucide&q=house$/);
  assert.deepEqual(primeiro.license, { name: "ISC", url: "https://lucide.dev/license", author: "Lucide Contributors", project: "https://lucide.dev" });
  assert.match(primeiro.svg, /^<svg/);
  assert.equal((await pedir("/api/search")).status, 400);
  // Idioma desconhecido (ou um caminho) não chega aos dicionários
  assert.equal((await pedir("/api/search?q=house&lang=../../package")).status, 200);
  const conjuntos = JSON.parse((await pedir("/api/sets")).corpo).sets;
  assert.deepEqual(conjuntos.find((s) => s.key === "phosphor").variants, ["regular", "thin", "light", "bold", "fill", "duotone"]);
});

test("API: /icon/…svg aplica o estilo do endereço, credita o conjunto e não roda nada", async () => {
  const res = await pedir("/icon/lucide/house.svg?size=40&stroke=1.5&color=%23e11d48&anim=spin");
  assert.equal(res.status, 200);
  assert.match(res.headers["content-type"], /^image\/svg\+xml/);
  assert.equal(res.headers["content-security-policy"], "default-src 'none'; style-src 'unsafe-inline'; img-src data:");
  assert.equal(res.headers["x-content-type-options"], "nosniff");
  assert.match(res.corpo, /^<svg[^>]*width="40"[^>]*stroke="#e11d48"[^>]*stroke-width="1.5"[^>]*><!-- Lucide · ISC · https:\/\/lucide.dev -->/);
  assert.match(res.corpo, /il-girar/);
  assert.equal((await pedir("/icon/lucide/nada.svg")).status, 404);
  assert.equal((await pedir("/icon/../server.js")).status, 404);
  assert.equal((await pedir("/icon/lucide/house.png")).status, 404);
});
