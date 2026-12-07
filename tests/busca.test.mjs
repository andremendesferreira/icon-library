// Busca por nome e por palavra-chave (tags), contagem em outros conjuntos e o
// script que gera as tags do Feather e do Bootstrap.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

import { IconModel } from "../public/js/models/IconModel.js";
import { FONTES } from "../public/js/models/iconSets.js";

const require = createRequire(import.meta.url);
const { lerTar, tagsDoCabecalho } = require("../scripts/generate-icon-tags.js");

const item = (nome, grupo, tags = []) => ({ nome, grupo, tags, tipo: "svg", suportado: true });

function modelo() {
  const model = new IconModel();
  model.exibir("lucide", {
    itens: [
      item("trash", "ui", ["garbage", "delete"]),
      item("x", "ui", ["close", "delete"]),
      item("delete", "ui"),
      item("house", "home", ["home"]),
    ],
    usouAlternativa: false,
  });
  return model;
}

test("filtrar: acha pelo nome e pela tag, com os do nome primeiro", () => {
  const model = modelo();
  const [[grupo, itens]] = model.filtrar({ busca: "delete", apenasSuportados: false });
  assert.equal(grupo, "ui");
  assert.deepEqual(itens.map((i) => i.nome), ["delete", "trash", "x"]);
  assert.deepEqual(model.filtrar({ busca: "  HOME ", apenasSuportados: false }).map(([g]) => g), ["home"]);
  assert.deepEqual(model.filtrar({ busca: "nada", apenasSuportados: false }), []);
});

test("contarEm: só conjuntos já baixados; nada baixado é null", () => {
  const model = modelo();
  model.cache.set("feather", { itens: [item("trash 2", "x", ["delete"]), item("bin", "x")], usouAlternativa: false });
  assert.equal(model.contarEm("feather", "delete"), 1);
  assert.equal(model.contarEm("feather", "zzz"), 0);
  assert.equal(model.contarEm("bootstrap", "delete"), null);
});

test("carregar: tags que não chegam não trocam as categorias pela lista de letras", async () => {
  const model = new IconModel();
  const original = globalThis.fetch;
  globalThis.fetch = async (url) =>
    String(url).includes("tags")
      ? { ok: false, status: 404 }
      : { ok: true, json: async () => (String(url).includes("categories") ? { home: ["buildings"] } : { home: [["path", { d: "M1 1" }]] }) };
  const avisos = console.warn;
  console.warn = () => {};
  try {
    const dados = await model.carregar("lucide");
    assert.equal(dados.usouAlternativa, false);
    assert.deepEqual(dados.itens[0].tags, []);
    assert.equal(dados.itens[0].grupo, "buildings");
  } finally {
    globalThis.fetch = original;
    console.warn = avisos;
  }
});

test("conjuntos: Lucide e Feather levam as tags de cada ícone", () => {
  const [lucide] = FONTES.lucide.montar([{ "trash-2": [] }, undefined, { "trash-2": ["garbage"] }]);
  assert.deepEqual(lucide.tags, ["garbage"]);
  const [feather] = FONTES.feather.montar([{ "trash-2": "" }, undefined, { feather: { "trash-2": ["bin"] } }]);
  assert.deepEqual(feather.tags, ["bin"]);
  const [semTags] = FONTES.feather.montar([{ x: "" }, undefined, undefined]);
  assert.deepEqual(semTags.tags, []);
});

test("generate-icon-tags: lê as tags do cabeçalho e os arquivos de um .tar", () => {
  const pagina = "---\ntitle: Trash\ncategories:\n  - UI\ntags:\n  - trash-can\n  - 'garbage'\n  - delete\n---\n# Trash\n";
  assert.deepEqual(tagsDoCabecalho(pagina), ["trash-can", "garbage", "delete"]);
  assert.deepEqual(tagsDoCabecalho("---\ntitle: X\n---\n"), []);
  // Um .tar mínimo: cabeçalho de 512 bytes, conteúdo em blocos de 512, fim zerado
  const conteudo = Buffer.from("olá");
  const cabecalho = Buffer.alloc(512);
  cabecalho.write("pasta/a.md", 0);
  cabecalho.write(conteudo.length.toString(8).padStart(11, "0"), 124);
  cabecalho.write("0", 156);
  const tar = Buffer.concat([cabecalho, conteudo, Buffer.alloc(512 - conteudo.length), Buffer.alloc(1024)]);
  const [arquivo, ...resto] = lerTar(tar);
  assert.equal(arquivo.nome, "pasta/a.md");
  assert.equal(arquivo.conteudo.toString("utf8"), "olá");
  assert.equal(resto.length, 0);
});

test("filtrar: com busca, a categoria com o melhor acerto vem primeiro", () => {
  const model = new IconModel();
  model.exibir("lucide", {
    itens: [
      item("bookmark minus", "account", ["remove", "deleted"]),
      item("trash", "files", ["delete"]),
      item("delete column", "text"),
    ],
    usouAlternativa: false,
  });
  // Nome (text) antes de tag igual (files) antes de tag que só contém (account)
  assert.deepEqual(model.filtrar({ busca: "delete", apenasSuportados: false }).map(([g]) => g), ["text", "files", "account"]);
  // Sem busca, a ordem alfabética de sempre
  assert.deepEqual(model.filtrar({ busca: "", apenasSuportados: false }).map(([g]) => g), ["account", "files", "text"]);
});

test("filtrar: nome igual antes de nome que começa com a palavra, antes de nome que a contém", () => {
  const model = new IconModel();
  model.exibir("lucide", {
    itens: [item("trash off", "a"), item("bin trash", "b"), item("trash", "c")],
    usouAlternativa: false,
  });
  assert.deepEqual(model.filtrar({ busca: "trash", apenasSuportados: false }).map(([, [i]]) => i.nome), ["trash", "trash off", "bin trash"]);
});

test("filtrar: contorno ou preenchido só nos conjuntos com as duas versões", () => {
  const model = new IconModel();
  const itens = [
    { ...item("heart", "a"), variante: "contorno" },
    { ...item("heart fill", "a"), variante: "preenchido" },
    { ...item("alarm", "b"), variante: "contorno" },
  ];
  model.exibir("bootstrap", { itens, usouAlternativa: false });
  const nomes = (variante) => model.filtrar({ busca: "", apenasSuportados: false, variante }).flatMap(([, i]) => i.map((x) => x.nome));
  assert.deepEqual(nomes("todos"), ["heart", "heart fill", "alarm"]);
  assert.deepEqual(nomes("preenchido"), ["heart fill"]);
  assert.deepEqual(nomes("contorno"), ["heart", "alarm"]);
  // Lucide não tem variantes: o filtro não vale
  model.exibir("lucide", { itens, usouAlternativa: false });
  assert.equal(model.filtrar({ busca: "", apenasSuportados: false, variante: "preenchido" }).flatMap(([, i]) => i).length, 3);
});

test("Bootstrap e Tabler têm contorno e preenchido para filtrar", () => {
  // A leitura do sprite do Bootstrap (montar) usa o DOMParser do navegador: conferida no navegador
  assert.deepEqual(Object.keys(FONTES).filter((chave) => FONTES[chave].temVariantes), ["tabler", "bootstrap", "heroicons", "iconoir", "remix", "phosphor", "fluentemoji", "linemd"]);
});

// Conjuntos do Iconify (icons.json com o corpo de cada SVG)
const TRACO = '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M2 12h20"/>';
const CHEIO = '<path fill="currentColor" d="M2 2h20v20z"/>';

test("Heroicons: contorno de traço ajustável, solid, mini (20) e micro (16)", () => {
  const dados = { width: 24, height: 24, icons: { home: { body: TRACO }, "home-solid": { body: CHEIO }, "home-20-solid": { body: CHEIO, width: 20, height: 20 }, "home-16-solid": { body: CHEIO, width: 16, height: 16 }, velho: { body: CHEIO, hidden: true } } };
  const itens = FONTES.heroicons.montar([dados, { heroicons: { home: ["home"] } }]);
  assert.deepEqual(itens.map((i) => [i.nome, i.variante, i.grupo]), [
    ["home", "contorno", "home"],
    ["home solid", "preenchido", "home"],
    ["home mini", "preenchido", "home"],
    ["home micro", "preenchido", "home"],
  ]);
  // O traço sai das formas e fica na tag de fora, onde o controle "Traço" o ajusta
  assert.match(itens[0].svg, /^<svg[^>]*stroke-width="2"[^>]*><path fill="none" stroke="currentColor"[^>]*d="M2 12h20"\/><\/svg>$/);
  assert.ok(!/<path[^>]*stroke-width/.test(itens[0].svg));
  assert.match(itens[2].svg, /viewBox="0 0 20 20"/);
  assert.ok(!itens.some((i) => i.nome === "velho"), "ícones escondidos (hidden) ficam de fora");
  // Sem as categorias (opcionais): grupos pela letra
  assert.equal(FONTES.heroicons.montar([dados, undefined])[0].grupo, "H");
});

test("Iconoir e Remix Icon: contorno/preenchido pelo sufixo e categorias pelo nome-base", () => {
  const iconoir = FONTES.iconoir.montar([{ width: 24, height: 24, icons: { home: { body: TRACO }, "home-solid": { body: CHEIO }, eject: { body: CHEIO } } }, { iconoir: { home: ["home"] } }]);
  assert.deepEqual(iconoir.map((i) => [i.nome, i.variante, i.grupo]), [["home", "contorno", "home"], ["home solid", "preenchido", "home"], ["eject", "contorno", "others"]]);
  assert.match(iconoir[0].svg, /stroke-width="2"/);
  // Um "regular" sem traço vai como desenho preenchido, sem perder a forma
  assert.match(iconoir[2].svg, /fill="currentColor"/);
  const remix = FONTES.remix.montar([{ width: 24, height: 24, icons: { "home-line": { body: CHEIO }, "home-fill": { body: CHEIO } } }, { remix: { home: ["buildings"] } }]);
  assert.deepEqual(remix.map((i) => [i.nome, i.variante, i.grupo]), [["home line", "contorno", "buildings"], ["home fill", "preenchido", "buildings"]]);
});

test("Line MD e SVG Spinners: marcados como animados; o filled é a variante preenchida", async () => {
  const { temAnimacao, congelarAnimacao } = await import("../public/js/models/animacao.js");
  const anima = '<path stroke="currentColor" stroke-width="2" stroke-dasharray="18" d="M4 4h16"><animate fill="freeze" attributeName="stroke-dashoffset" dur="0.3s" values="18;0"/></path>';
  const itens = FONTES.linemd.montar({ width: 24, height: 24, icons: { home: { body: anima }, "home-filled": { body: CHEIO } } });
  assert.deepEqual(itens.map((i) => [i.nome, i.variante, i.animado, i.grupo]), [["home", "contorno", true, "H"], ["home filled", "preenchido", false, "H"]]);
  assert.match(itens[0].svg, /^<svg[^>]*stroke-width="2"/);
  assert.ok(!/<path[^>]*stroke-width/.test(itens[0].svg), "o traço fica ajustável");
  assert.equal(FONTES.spinners.montar({ icons: { "90-ring": { body: '<path d="M1 1"><animateTransform attributeName="transform" type="rotate" dur="1s" values="0 12 12;360 12 12" repeatCount="indefinite"/></path>' } } })[0].animado, true);
  assert.ok(temAnimacao(anima) && !temAnimacao(CHEIO));
  // Sem DOMParser (Node), volta como está; o congelamento é conferido no navegador
  assert.equal(congelarAnimacao(anima, null), anima);
});

test("Phosphor: seis pesos como variantes, abre no regular, tags e categorias pelo nome-base", async () => {
  const { IconModel } = await import("../public/js/models/IconModel.js");
  const icons = Object.fromEntries(["house", "house-thin", "house-light", "house-bold", "house-fill", "house-duotone"].map((n) => [n, { body: CHEIO }]));
  const itens = FONTES.phosphor.montar([{ width: 256, height: 256, icons }, { phosphor: { house: ["system"] } }, { phosphor: { house: ["homes"] } }]);
  assert.deepEqual(itens.map((i) => [i.nome, i.variante]), [["house", "regular"], ["house thin", "thin"], ["house light", "light"], ["house bold", "bold"], ["house fill", "fill"], ["house duotone", "duotone"]]);
  assert.ok(itens.every((i) => i.grupo === "system" && i.tags[0] === "homes"));
  assert.match(itens[0].svg, /viewBox="0 0 256 256"/);
  const model = new IconModel();
  assert.deepEqual(model.variantesDe("phosphor").map((v) => v.url), ["regular", "thin", "light", "bold", "fill", "duotone"]);
  assert.equal(FONTES.phosphor.varianteInicial, "regular");
  assert.deepEqual(model.variantesDe("bootstrap").map((v) => v.url), ["outline", "filled"]);
  assert.deepEqual(model.variantesDe("lucide"), []);
});

test("Simple Icons: só logos que ainda estão nos dados, com marca, cor, fonte, diretrizes e licença própria", async () => {
  const { slugDaMarca } = await import("../public/js/models/iconSets.js");
  const icons = { github: { body: CHEIO }, nodedotjs: { body: CHEIO }, heroku: { body: CHEIO } };
  const marcas = [
    { title: "GitHub", hex: "181717", source: "https://github.com/logos", guidelines: "https://github.com/logos" },
    { title: "Node.js", hex: "5FA04E", source: "https://nodejs.org", license: { type: "custom", url: "https://nodejs.org/trademark" }, aliases: { aka: ["node"] } },
  ];
  const itens = FONTES.simpleicons.montar([{ width: 24, height: 24, icons }, marcas]);
  assert.deepEqual(itens.map((i) => [i.nome, i.slug, i.grupo]), [["GitHub", "github", "G"], ["Node.js", "nodedotjs", "N"]], "heroku foi retirado: fica de fora");
  assert.deepEqual(itens[0].marca, { titulo: "GitHub", cor: "#181717", fonte: "https://github.com/logos", diretrizes: "https://github.com/logos", licenca: null, licencaUrl: null });
  assert.equal(itens[1].marca.licenca, "custom");
  assert.equal(itens[1].marca.licencaUrl, "https://nodejs.org/trademark");
  assert.ok(itens[1].tags.includes("node"));
  assert.equal(slugDaMarca("Node.js"), "nodedotjs");
  assert.equal(slugDaMarca("Café & Co+"), "cafeandcoplus");
});

test("Fluent Emoji: colorido, tons de pele como variantes, categoria e o caractere como palavra-chave", () => {
  const corpo = '<g fill="none"><path fill="#ffb02e" d="M1 1"/></g>';
  const icons = { "waving-hand": { body: corpo }, "waving-hand-medium-dark": { body: corpo }, "red-heart": { body: corpo } };
  const itens = FONTES.fluentemoji.montar([{ width: 32, height: 32, icons }, { categories: { "People & Body": ["waving-hand"], Symbols: ["red-heart"] } }, { "1f44b": "waving-hand", "1f44b-1f3fe": "waving-hand-medium-dark" }]);
  assert.deepEqual(itens.map((i) => [i.nome, i.variante, i.grupo, i.tags[0]]), [
    ["waving hand", "default", "people & body", "👋"],
    ["waving hand medium dark", "medium-dark", "people & body", "👋🏾"],
    ["red heart", "default", "symbols", undefined],
  ]);
  assert.match(itens[0].svg, /viewBox="0 0 32 32"[^>]*><g fill="none"><path fill="#ffb02e"/);
  assert.equal(FONTES.fluentemoji.temCor, undefined, "colorido: sem controle de cor");
  assert.equal(FONTES.fluentemoji.varianteInicial, "default");
});

test("Origem e licença: todo conjunto tem autor (ou o do ícone), licença e links https", async () => {
  const { ORIGENS } = await import("../public/js/models/iconSets.js");
  for (const chave of Object.keys(FONTES)) {
    const origem = ORIGENS[chave];
    assert.ok(origem, `sem origem: ${chave}`);
    assert.ok(origem.licenca, `sem licença: ${chave}`);
    assert.match(origem.site, /^https:\/\//, chave);
    assert.match(origem.textoLicenca, /^https:\/\//, chave);
  }
});

test("Tabler: contorno, preenchido com sufixo, categoria em minúsculas e palavras-chave", () => {
  const no = [["path", { d: "M5 12l-2 0l9 -9l9 9l-2 0" }]];
  const itens = FONTES.tabler.montar([
    { home: no, "arrow-left": no },
    { home: [["path", { d: "M12 2l9 9z" }]] },
    { home: { category: "Buildings", tags: ["house"] } },
  ]);
  const [casa, seta, cheia] = itens;
  assert.deepEqual([casa.nome, casa.variante, casa.editavel, casa.grupo, casa.tags], ["home", "contorno", undefined, "buildings", ["house"]]);
  assert.match(casa.svg, /stroke="currentColor"[^>]*><path d="M5 12l-2 0l9 -9l9 9l-2 0"\/><\/svg>$/);
  assert.equal(seta.grupo, "others", "sem categoria no icons.json");
  assert.deepEqual([cheia.nome, cheia.variante, cheia.editavel], ["home filled", "preenchido", undefined]);
  assert.match(cheia.svg, /fill="currentColor"/);
  // Sem o icons.json (opcional): busca só pelo nome, grupos pela letra
  assert.equal(FONTES.tabler.montar([{ home: no }, {}, undefined])[0].grupo, "H");
});

test("Todos os conjuntos: junta os já baixados, agrupa por conjunto e ordena pelo melhor acerto", async () => {
  const { TODOS } = await import("../public/js/models/IconModel.js");
  const model = new IconModel();
  const com = (chave, itens) => itens.map((i) => ({ ...i, conjunto: chave }));
  // Iconlibrary sem servidor: falha e fica de fora; os outros vêm do cache
  for (const chave of Object.keys(FONTES)) if (chave !== "iconlibrary") model.cache.set(chave, { itens: [], usouAlternativa: false });
  model.cache.set("lucide", { itens: com("lucide", [item("house", "home"), item("trash", "ui")]), usouAlternativa: false });
  model.cache.set("bootstrap", { itens: com("bootstrap", [item("trash", "x"), item("trash fill", "x")]), usouAlternativa: false });
  model.carregar = async (chave) => {
    if (!model.cache.has(chave)) throw new Error("offline");
    return model.cache.get(chave);
  };
  const dados = await model.carregarTodos();
  assert.equal(dados.itens.length, 4);
  model.exibir(TODOS, dados);
  assert.ok(model.modoTodos);
  assert.deepEqual(model.contarGrupos(), [["Bootstrap", 2], ["Lucide", 2]]);
  // "house" só no Lucide: ele vem primeiro; "trash" empata e fica na ordem alfabética
  assert.deepEqual(model.filtrar({ busca: "house", apenasSuportados: false }).map(([g]) => g), ["Lucide"]);
  assert.deepEqual(model.filtrar({ busca: "trash", apenasSuportados: false }).map(([g, i]) => [g, i.length]), [["Bootstrap", 2], ["Lucide", 1]]);
  // A categoria vira o conjunto
  model.alternarGrupo("Lucide", true);
  assert.deepEqual(model.filtrar({ busca: "trash", apenasSuportados: false }).map(([g]) => g), ["Lucide"]);
  assert.deepEqual(model.resumo(), { total: 4, todos: true });
  // Nenhum conjunto disponível: erro
  const vazio = new IconModel();
  vazio.carregar = async () => { throw new Error("offline"); };
  await assert.rejects(vazio.carregarTodos(), /offline/);
});

test("Vários conjuntos: escolha normalizada, seções por conjunto e resumo com os nomes", async () => {
  const { TODOS } = await import("../public/js/models/IconModel.js");
  const model = new IconModel();
  // Ordem do seletor, sem repetidas nem desconhecidas; uma só vira a própria
  // chave, todas viram "Todos", nenhuma válida vira null
  assert.equal(model.escolha(["bootstrap", "lucide", "lucide", "nada"]), "lucide,bootstrap");
  assert.equal(model.escolha(["feather"]), "feather");
  assert.equal(model.escolha(Object.keys(FONTES)), TODOS);
  assert.equal(model.escolha(["all"]), TODOS);
  assert.equal(model.escolha([""]), null);
  assert.ok(model.ehVarios("lucide,bootstrap"));
  assert.ok(!model.ehVarios("lucide"));
  assert.ok(!model.ehVarios(TODOS));
  const com = (chave, itens) => itens.map((i) => ({ ...i, conjunto: chave }));
  model.cache.set("lucide", { itens: com("lucide", [item("house", "home"), item("trash", "ui")]), usouAlternativa: false });
  model.cache.set("bootstrap", { itens: com("bootstrap", [item("trash", "x")]), usouAlternativa: false });
  const dados = await model.carregarVarias(model.chavesDe("lucide,bootstrap"));
  model.exibir("lucide,bootstrap", dados);
  assert.ok(model.modoTodos);
  assert.deepEqual(model.fontesExibidas, ["lucide", "bootstrap"]);
  assert.deepEqual(model.contarGrupos(), [["Bootstrap", 1], ["Lucide", 2]]);
  assert.equal(model.rotuloTodos, "sets.sections");
  // Traço e cor valem porque o Lucide os tem; o filtro de contorno/preenchido não
  assert.deepEqual(model.personalizavel, { traco: true, cor: true });
  assert.ok(!model.temVariantes);
  assert.deepEqual(model.resumo(), { total: 3, conjuntos: ["Lucide", "Bootstrap"] });
});
