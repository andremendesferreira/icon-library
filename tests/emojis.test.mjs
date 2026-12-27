// Guia de emojis: a lista completa (pages/emoji-icons/lista.json) com o nome
// do CLDR em inglês e português, e o filtro que só aparece com JavaScript.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ler = (caminho) => readFileSync(new URL(`../${caminho}`, import.meta.url), "utf8");
const lista = JSON.parse(ler("pages/emoji-icons/lista.json"));

test("lista de emojis: grupos oficiais, todos com nome nos dois idiomas", () => {
  assert.equal(lista.grupos.length, 9);
  const todos = lista.grupos.flatMap((g) => {
    assert.ok(g.en && g["pt-BR"], JSON.stringify(g.en));
    return g.emojis;
  });
  assert.ok(todos.length > 1800, String(todos.length));
  assert.equal(new Set(todos.map((e) => e[0])).size, todos.length, "emoji repetido");
  for (const [emoji, nomeEn, , nomePt] of todos) {
    assert.ok(nomeEn?.trim(), emoji);
    assert.ok(nomePt?.trim(), emoji);
  }
  const polegar = todos.find((e) => e[0] === "👍");
  assert.equal(polegar[3], "polegar para cima");
  assert.match(polegar[4], /\bjoia\b/);
});

test("guia de emojis: a lista completa na página, com o filtro escondido sem JavaScript", () => {
  for (const [arquivo, idioma] of [
    ["public/emoji-icons.html", "en"],
    ["public/emoji-icons.pt-BR.html", "pt-BR"],
  ]) {
    const html = ler(arquivo);
    assert.equal((html.match(/<details class="emoji-grupo">/g) ?? []).length, 9, arquivo);
    const itens = html.match(/<ul class="emoji-nomes">[\s\S]*?<\/ul>/g).join("").match(/<li>/g).length;
    assert.equal(itens, lista.grupos.reduce((n, g) => n + g.emojis.length, 0), arquivo);
    assert.match(html, /<p class="emoji-filtro" hidden>/, arquivo);
    assert.match(html, /<input type="search" id="emoji-filtro"[^>]*data-clarity-mask="true"/, arquivo);
    assert.match(html, /<script src="js\/views\/copiarEmoji\.js" defer><\/script>/, arquivo);
    const nome = idioma === "en" ? "thumbs up" : "polegar para cima";
    assert.match(html, new RegExp(`data-emoji="👍"[^>]*><span aria-hidden="true">👍</span> ${nome}</button>`), arquivo);
  }
});
