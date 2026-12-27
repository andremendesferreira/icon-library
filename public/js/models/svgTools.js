// Transformações do texto SVG que vai para a cópia, o download e o scratchpad.
// Funções puras: não tocam o DOM (testadas em tests/).

export const ESTILO_PADRAO = Object.freeze({ tamanho: 24, traco: 2, cor: null, decorativo: false, animacao: null });

// Tamanho, espessura do traço e cor escolhidos pelo usuário. Só a tag <svg>
// de fora muda; cor nula mantém "currentColor" (herda a cor do texto).
// decorativo: aria-hidden="true", para leitores de tela pularem o ícone que
// fica ao lado de um texto (o rótulo já diz o que ele é).
// animacao: uma das ANIMACOES, embutida no SVG como CSS (comAnimacao)
export function aplicarEstilo(svg, { tamanho, traco, cor, decorativo, animacao } = ESTILO_PADRAO) {
  let resultado = svg.replace(/^<svg\b[^>]*>/, (tag) => {
    tag = tag
      .replace(/\swidth="[^"]*"/, ` width="${tamanho}"`)
      .replace(/\sheight="[^"]*"/, ` height="${tamanho}"`);
    if (decorativo && !/\saria-hidden=/.test(tag)) tag = tag.replace(/>$/, ' aria-hidden="true">');
    // Só ícones de traço têm stroke-width na tag de fora
    return tag.replace(/\sstroke-width="[^"]*"/, ` stroke-width="${traco}"`);
  });
  if (cor) resultado = resultado.replaceAll("currentColor", cor);
  return comAnimacao(resultado, animacao);
}

// ── Animação em CSS para qualquer ícone ─────────────────────────────────────
// O SVG ganha um <style> e o desenho vai para um <g class="il-anim il-…">.
// Funciona colado no HTML, num arquivo .svg e num <img>, sem JavaScript, e
// fica parado para quem pediu ao sistema menos movimento.
export const ANIMACOES = ["girar", "pulsar", "balancar", "quicar", "desenhar"];

const QUADROS = {
  girar: "@keyframes il-girar{to{transform:rotate(1turn)}}.il-girar{animation:il-girar 1.2s linear infinite}",
  pulsar: "@keyframes il-pulsar{50%{transform:scale(.8);opacity:.6}}.il-pulsar{animation:il-pulsar 1.2s ease-in-out infinite}",
  balancar:
    "@keyframes il-balancar{0%,60%,100%{transform:rotate(0)}10%{transform:rotate(14deg)}20%{transform:rotate(-12deg)}30%{transform:rotate(9deg)}40%{transform:rotate(-6deg)}50%{transform:rotate(3deg)}}.il-balancar{animation:il-balancar 1.6s ease-in-out infinite}",
  quicar:
    "@keyframes il-quicar{0%,100%{transform:translateY(0);animation-timing-function:cubic-bezier(.8,0,1,1)}50%{transform:translateY(-10%);animation-timing-function:cubic-bezier(0,0,.2,1)}}.il-quicar{animation:il-quicar 1s infinite}",
  // Traço que se desenha: cada forma com pathLength="1" vai de 1 a 0
  desenhar:
    "@keyframes il-desenhar{0%{stroke-dashoffset:1}60%,100%{stroke-dashoffset:0}}.il-desenhar [pathLength]{stroke-dasharray:1;stroke-dashoffset:1;animation:il-desenhar 2s ease-in-out infinite}",
  // "Desenhar" num ícone sem traço (preenchido, emoji): aparece aos poucos
  surgir: "@keyframes il-surgir{0%{opacity:0}60%,100%{opacity:1}}.il-surgir{animation:il-surgir 2s ease-in-out infinite}",
};
const BASE = ".il-anim{transform-box:view-box;transform-origin:50% 50%}";
const SEM_MOVIMENTO =
  "@media (prefers-reduced-motion:reduce){.il-anim,.il-anim *{animation:none!important;stroke-dashoffset:0!important}}";
const FORMAS = /<(path|line|polyline|polygon|circle|ellipse|rect)\b(?![^>]*\spathLength=)/g;
const SMIL = /<(?:animate|set|animateTransform|animateMotion)[\s/>]/;

export function comAnimacao(svg, animacao) {
  if (!animacao || !ANIMACOES.includes(animacao)) return svg;
  // Já animado por dentro (Line MD, SVG Spinners): fica como está
  if (SMIL.test(svg)) return svg;
  const abertura = /^<svg\b[^>]*>/.exec(svg);
  const fim = svg.lastIndexOf("</svg>");
  if (!abertura || fim < 0) return svg;
  let corpo = svg.slice(abertura[0].length, fim);
  let nome = animacao;
  if (animacao === "desenhar") {
    const deTraco = /\sstroke="(?!none")[^"]+"/.test(abertura[0] + corpo);
    if (deTraco) corpo = corpo.replace(FORMAS, '<$1 pathLength="1"');
    else nome = "surgir";
  }
  const estilo = `<style>${BASE}${QUADROS[nome]}${SEM_MOVIMENTO}</style>`;
  return `${abertura[0]}${estilo}<g class="il-anim il-${nome}">${corpo}</g></svg>`;
}

// "arrow up right" → "ArrowUpRightIcon"
export function nomeDeComponente(nome) {
  const base = nome
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((parte) => parte[0].toUpperCase() + parte.slice(1))
    .join("");
  // Componente React não pode começar com número (ex.: "1st place medal")
  return (/^[A-Z]/.test(base) ? base : `Icon${base}`) + "Icon";
}

// SVG → componente React: atributos com hífen viram camelCase (exceto aria-*
// e data-*, que o JSX aceita como estão) e as props vão para o <svg>
export function paraReact(svg, nome) {
  const jsx = svg
    // Comentários (<!-- -->) não existem no JSX e quebrariam o build
    .replace(/<!--[\s\S]*?-->/g, "")
    // CSS da animação como texto: as chaves dele virariam expressões do JSX
    .replace(/<style>([\s\S]*?)<\/style>/, (_, css) => `<style>{\`${css}\`}</style>`)
    .replace(/\s([a-z]+(?:-[a-z]+)+)=/g, (trecho, atributo) =>
      /^(aria|data)-/.test(atributo)
        ? trecho
        : ` ${atributo.replace(/-([a-z])/g, (_, letra) => letra.toUpperCase())}=`,
    )
    .replace(/\sclass=/g, " className=")
    .replace(/^<svg\b([^>]*)>/, "<svg$1 {...props}>");
  return `export function ${nomeDeComponente(nome)}(props) {\n  return (\n    ${jsx}\n  );\n}\n`;
}

// SVG → componente Vue (arquivo .vue): atributos e classes passados ao
// componente caem no <svg>, que é a raiz do template
export function paraVue(svg) {
  // O Vue ignora <style> dentro do template: o CSS da animação vai para o
  // bloco <style> do componente
  const css = /<style>([\s\S]*?)<\/style>/.exec(svg)?.[1];
  const semEstilo = css ? svg.replace(/<style>[\s\S]*?<\/style>/, "") : svg;
  return `<template>\n  ${semEstilo}\n</template>\n${css ? `\n<style>\n${css}\n</style>\n` : ""}`;
}

// SVG → componente Svelte (arquivo .svelte): as props vão para o <svg>
export function paraSvelte(svg) {
  // Função no replace: num texto de troca, "$$" viraria "$"
  return `${svg.replace(/^<svg\b([^>]*)>/, (_, atributos) => `<svg${atributos} {...$$restProps}>`)}\n`;
}

// SVG → data URI para url(…) no CSS ou src de <img>. Fora do HTML não há
// texto para herdar a cor: "currentColor" vira a cor dada. Aspas duplas viram
// simples e só o que quebraria a URL é codificado, para o texto continuar legível.
export function paraDataUri(svg, cor = "#2c3e50") {
  const texto = svg.replaceAll("currentColor", cor).replace(/"/g, "'").replace(/>\s+</g, "><");
  return `data:image/svg+xml,${texto.replace(/[\r\n%#()<>?[\\\]^`{|}]/g, encodeURIComponent)}`;
}

// SVG → classe CSS. Ícones vetoriais usam mask: o desenho recorta a cor do
// fundo, e background-color: currentColor herda a cor do texto, como o SVG.
// Emoji (colorido) vai como background-image.
export function paraCss(svg, nome, { mascara = true, tamanho = 24 } = {}) {
  const url = `url("${paraDataUri(svg)}")`;
  const corpo = mascara
    ? [
        "  background-color: currentColor;",
        `  -webkit-mask: ${url} no-repeat center / contain;`,
        `  mask: ${url} no-repeat center / contain;`,
      ]
    : [`  background: ${url} no-repeat center / contain;`];
  return [
    `.icon-${nomeDeArquivo(nome)} {`,
    "  display: inline-block;",
    `  width: ${tamanho}px;`,
    `  height: ${tamanho}px;`,
    ...corpo,
    "}",
    "",
  ].join("\n");
}

// Nome de arquivo para download: "arrow up" → "arrow-up"
export function nomeDeArquivo(nome) {
  return (
    nome
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "icon"
  );
}
