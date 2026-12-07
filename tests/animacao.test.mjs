import { test } from "node:test";
import assert from "node:assert/strict";
import { ANIMACOES, aplicarEstilo, comAnimacao, paraReact, paraSvelte, paraVue } from "../public/js/models/svgTools.js";

const TRACO = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 12h16"/><circle cx="12" cy="12" r="9"/></svg>';
const CHEIO = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 16 16" fill="currentColor"><path d="M1 1h14v14z"/></svg>';

test("animação: sem escolha (ou desconhecida) o SVG fica igual", () => {
  assert.equal(comAnimacao(TRACO, null), TRACO);
  assert.equal(comAnimacao(TRACO, "explodir"), TRACO);
  assert.equal(aplicarEstilo(TRACO, { tamanho: 24, traco: 2, cor: null, decorativo: false }), TRACO);
});

test("animação: cada uma embrulha o desenho num <g> com o CSS, que respeita menos movimento", () => {
  for (const nome of ["girar", "pulsar", "balancar", "quicar"]) {
    const svg = comAnimacao(TRACO, nome);
    assert.match(svg, new RegExp(`^<svg[^>]*><style>[^<]*@keyframes il-${nome}[^<]*</style><g class="il-anim il-${nome}"><path d="M4 12h16"/>`), nome);
    assert.match(svg, /prefers-reduced-motion:reduce/);
    assert.match(svg, /<\/g><\/svg>$/);
  }
  assert.deepEqual(ANIMACOES, ["girar", "pulsar", "balancar", "quicar", "desenhar"]);
});

test("animação: desenhar põe pathLength nas formas de traço; sem traço, aparece aos poucos", () => {
  const traco = comAnimacao(TRACO, "desenhar");
  assert.match(traco, /<path pathLength="1" d="M4 12h16"\/><circle pathLength="1" cx="12"/);
  assert.match(traco, /class="il-anim il-desenhar"/);
  const cheio = comAnimacao(CHEIO, "desenhar");
  assert.match(cheio, /class="il-anim il-surgir"/);
  assert.ok(!/pathLength/.test(cheio));
});

test("animação: ícone que já se anima por dentro (SMIL) não ganha outra", () => {
  const smil = '<svg viewBox="0 0 24 24"><path d="M1 1"><animate attributeName="opacity" values="0;1"/></path></svg>';
  assert.equal(comAnimacao(smil, "girar"), smil);
});

test("animação: vai junto com tamanho e cor no estilo", () => {
  const svg = aplicarEstilo(TRACO, { tamanho: 48, traco: 1.5, cor: "#ff0000", decorativo: false, animacao: "girar" });
  assert.match(svg, /^<svg[^>]*width="48"[^>]*stroke="#ff0000"[^>]*stroke-width="1.5"/);
  assert.match(svg, /il-girar/);
});

test("animação nos componentes: React com o CSS em texto, Vue com o CSS no bloco <style>, Svelte como está", () => {
  const svg = comAnimacao(TRACO, "girar");
  const react = paraReact(svg, "seta");
  assert.match(react, /<style>\{`[^`]*@keyframes il-girar[^`]*`\}<\/style><g className="il-anim il-girar">/);
  const vue = paraVue(svg);
  assert.ok(!/<template>[\s\S]*<style>[\s\S]*<\/template>/.test(vue), "nada de <style> no template");
  assert.match(vue, /<\/template>\n\n<style>\n[^\n]*@keyframes il-girar/);
  assert.match(paraSvelte(svg), /<style>[^<]*il-girar/);
  // Sem animação, o Vue continua só com o template
  assert.equal(paraVue(TRACO), `<template>\n  ${TRACO}\n</template>\n`);
});
