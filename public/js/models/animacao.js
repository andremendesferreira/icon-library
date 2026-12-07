// Ícones animados (Line MD, SVG Spinners): animações SMIL dentro do SVG
// (<animate>, <set>, <animateTransform>, <animateMotion>).
//
// O SVG copiado ou baixado mantém a animação. O editor, o scratchpad e o PNG
// recebem o último quadro, parado: o editor e o scratchpad passam todo SVG
// por lerSvg, que descarta as tags de animação (por segurança), e um ícone que
// "se desenha" começa invisível — sem animação, ficaria em branco.

const TAGS_ANIMACAO = ["animate", "set", "animateTransform", "animateMotion"];

export const temAnimacao = (svg) => /<(animate|set|animateTransform|animateMotion)\b/.test(svg ?? "");

// Valor em que a animação para: o "to" ou o último de "values". Uma animação
// que se repete para sempre fica no primeiro valor (o repouso); uma que não
// congela (fill="remove") volta ao valor de antes, sem mudar nada.
// Atributos que, em zero, somem com a forma: num ícone que pulsa (raio de 0 a
// 2 e de volta a 0), o quadro parado mostra o pico, não o nada
const SOMEM_EM_ZERO = new Set(["r", "rx", "ry", "width", "height", "opacity", "fill-opacity", "stroke-opacity"]);

function valorFinal(no) {
  const repete = no.getAttribute("repeatCount") === "indefinite";
  const valores = no.getAttribute("values")?.split(";").map((v) => v.trim()).filter(Boolean);
  if (no.localName === "set") return no.getAttribute("to");
  let valor = repete ? (valores?.[0] ?? no.getAttribute("from")) : no.getAttribute("to") ?? valores?.at(-1) ?? null;
  // Sem fill="freeze" a animação volta ao valor de antes: vale só se ele sumir
  if (!repete && no.getAttribute("fill") !== "freeze") valor = null;
  const atributo = no.getAttribute("attributeName");
  const antes = valor ?? no.parentNode?.getAttribute?.(atributo);
  if (SOMEM_EM_ZERO.has(atributo) && Number(antes) === 0 && valores) {
    const numeros = valores.map(Number).filter((n) => !Number.isNaN(n));
    if (numeros.length) return String(Math.max(...numeros));
  }
  return valor;
}

// O SVG no último quadro, sem nenhuma tag de animação. Usa o DOMParser do
// navegador; um texto que não é SVG volta como está.
export function congelarAnimacao(svg, Parser = globalThis.DOMParser) {
  if (!temAnimacao(svg) || !Parser) return svg;
  const doc = new Parser().parseFromString(svg, "image/svg+xml");
  if (doc.querySelector("parsererror")) return svg;
  for (const no of [...doc.querySelectorAll(TAGS_ANIMACAO.join(","))]) {
    const alvo = no.parentNode;
    const atributo = no.getAttribute("attributeName");
    // transform e movimento: o repouso é o desenho sem eles
    if (no.localName === "animate" || no.localName === "set") {
      const valor = valorFinal(no);
      if (atributo && valor !== null && alvo?.setAttribute) alvo.setAttribute(atributo, valor);
    }
    no.remove();
  }
  return new XMLSerializer().serializeToString(doc.documentElement);
}
