// Páginas geradas (scripts/build-pages.mjs): breadcrumb na tela e em JSON-LD,
// e os passos ilustrados no topo do Guia, já traduzidos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const pasta = new URL("../public/", import.meta.url);
const geradas = readdirSync(pasta).filter((f) =>
  /^(guide|about|privacy|license|lucide-icons|tabler-icons|phosphor-icons|heroicons|iconoir|remix-icon|simple-icons|fluent-emoji|animated-icons|feather-icons|bootstrap-icons|emoji-icons|lgpd-icon|local-llm-coding|react-svg-icons|svg-editor)(\.[\w-]+)?\.html$/.test(f),
);
const ler = (f) => readFileSync(new URL(f, pasta), "utf8");

test("toda página gerada tem breadcrumb com JSON-LD BreadcrumbList válido", () => {
  assert.ok(geradas.length >= 40);
  for (const f of geradas) {
    const html = ler(f);
    const ld = /<script type="application\/ld\+json">([^<]*)<\/script>/.exec(html);
    assert.ok(ld, `${f}: sem JSON-LD`);
    const dados = JSON.parse(ld[1]);
    assert.equal(dados["@type"], "BreadcrumbList", f);
    assert.equal(dados.itemListElement.length, 2, f);
    assert.match(dados.itemListElement[1].item, new RegExp(`/${f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`), f);
    assert.match(html, /<nav class="page__trilha" aria-label="[^"]+">/, `${f}: sem breadcrumb na tela`);
    assert.match(html, /<li aria-current="page">[^<]+<\/li>/, f);
  }
});

test("o Guia começa com os três passos ilustrados, traduzidos", () => {
  for (const f of geradas.filter((g) => g.startsWith("guide"))) {
    const html = ler(f);
    assert.equal((html.match(/<li class="passo">/g) || []).length, 3, f);
    assert.doesNotMatch(html, /data-i18n/, `${f}: texto não traduzido`);
  }
  assert.match(ler("guide.pt-BR.html"), /<h2 id="quick-start">Comece em 30 segundos<\/h2>/);
  assert.match(ler("guide.ja.html"), /鉛筆で編集/);
});

test("prévia de compartilhamento grande (1200 × 630) e artigos com JSON-LD Article", () => {
  const todas = readdirSync(pasta).filter((f) => f.endsWith(".html"));
  for (const f of todas) {
    const html = ler(f);
    if (!html.includes('property="og:image"')) continue;
    assert.match(html, /<meta property="og:image:width" content="1200" \/>/, f);
    assert.match(html, /<meta name="twitter:card" content="summary_large_image" \/>/, f);
    const imagem = /<meta property="og:image" content="https:\/\/iconlibrary\.io\/([^"]+)"/.exec(html)[1];
    assert.ok(readdirSync(new URL(imagem.replace(/[^/]+$/, ""), pasta)).includes(imagem.split("/").pop()), `${f}: falta ${imagem}`);
  }
  for (const f of todas.filter((g) => /^(lgpd-icon|local-llm-coding|react-svg-icons)(\.pt-BR)?\.html$/.test(g))) {
    const html = ler(f);
    assert.match(html, /<meta property="og:type" content="article" \/>/, f);
    const ld = [...html.matchAll(/<script type="application\/ld\+json">([^<]*)<\/script>/g)].map((m) => JSON.parse(m[1]));
    const artigo = ld.find((d) => d["@type"] === "Article");
    assert.ok(artigo?.headline && /^\d{4}-\d{2}-\d{2}$/.test(artigo.datePublished), f);
  }
});

// Blocos de código: linguagem na barra, botões de copiar e baixar (escondidos
// até codigo.js ligá-los), cores geradas e nenhum espaço a mais dentro do <pre>
test("blocos de código com linguagem, cores e botões de copiar e baixar", () => {
  let total = 0;
  for (const f of geradas) {
    const html = ler(f);
    const blocos = [...html.matchAll(/<div class="codigo">\n<div class="codigo__barra">([\s\S]*?)<\/div>\n<pre><code class="hljs language-([\w-]+)">([\s\S]*?)<\/code><\/pre>/g)];
    assert.equal(blocos.length, (html.match(/<pre[\s>]/g) ?? []).length, `${f}: todo <pre> é um bloco de código`);
    if (!blocos.length) continue;
    total += blocos.length;
    assert.match(html, /<script src="js\/views\/codigo\.js" defer><\/script>/, `${f}: carrega codigo.js`);
    assert.match(html, /<p class="codigo__aviso" role="status"/, `${f}: aviso para leitores de tela`);
    for (const [, barra, linguagem, codigo] of blocos) {
      assert.match(barra, /<span class="codigo__lingua">[^<]+<\/span>/, `${f}: nome da linguagem`);
      assert.match(barra, /<span class="codigo__acoes" hidden>/, `${f}: botões escondidos sem JavaScript`);
      assert.match(barra, /data-copiar aria-label="[^"]+"/, `${f}: botão de copiar`);
      assert.match(barra, /data-baixar="[\w.-]+\.\w+" aria-label="[^"]+"/, `${f}: botão de baixar com nome de arquivo`);
      // Uma linha de terminal (npm install …) não tem o que colorir
      if (linguagem !== "bash") assert.match(codigo, /class="hljs-/, `${f}: código colorido`);
    }
  }
  assert.ok(total >= 30, `só ${total} blocos de código`);
  // A indentação do <main> não entra no código
  const artigo = ler("react-svg-icons.html");
  assert.match(artigo, /HouseIcon<\/span>\(<span class="hljs-params">props<\/span>\) \{\n {2}<span class="hljs-keyword">return<\/span>/);
  assert.match(artigo, /data-baixar="HouseIcon\.jsx"/);
});
