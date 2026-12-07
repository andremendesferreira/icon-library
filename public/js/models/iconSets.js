// Conjuntos de ícones disponíveis: de onde vêm os dados e como viram itens.
// Para adicionar um conjunto, basta declarar uma nova entrada em FONTES.

// Versões fixas dos pacotes: uma versão nova só entra quando for trocada aqui
// (e testada), em vez de chegar sozinha e quebrar a página. Mantenha iguais às
// de scripts/generate-icon-categories.js e scripts/generate-icon-tags.js
// (depois de trocar, rode npm run tags).
export const VERSOES = {
  emoji: "0.9.0", // unicode-emoji-json
  lucide: "1.59.0", // lucide-static
  tabler: "3.52.0", // @tabler/icons
  feather: "4.29.2", // feather-icons
  bootstrap: "1.13.2", // bootstrap-icons
  // Os próximos vêm do pacote @iconify-json/<conjunto>: um icons.json com o
  // conjunto inteiro (o corpo de cada SVG e o tamanho da grade)
  heroicons: "1.2.3", // @iconify-json/heroicons (Heroicons 2.2.0)
  iconoir: "1.2.12", // @iconify-json/iconoir (Iconoir 7.12.1)
  remix: "1.2.10", // @iconify-json/ri (Remix Icon 4.8.0)
  linemd: "1.2.16", // @iconify-json/line-md (Line MD 3.0.5): animados
  spinners: "1.2.4", // @iconify-json/svg-spinners: animados
  phosphor: "1.2.2", // @iconify-json/ph (Phosphor 2.1.1; tags de @phosphor-icons/core)
  simpleicons: "1.2.106", // @iconify-json/simple-icons (Simple Icons 16.40.0)
  simpleiconsDados: "16.40.0", // simple-icons: marca, cor, fonte, diretrizes, licença
  fluentemoji: "1.2.6", // @iconify-json/fluent-emoji-flat (Fluent Emoji, Microsoft)
};

// Filtro de variante de um conjunto: valor (item.variante), o texto do botão
// (chave do i18n) e o nome no endereço (?style=). Bootstrap, Tabler e os
// demais usam contorno/preenchido; o Phosphor, os seis pesos.
export const VARIANTES_PADRAO = [
  { valor: "contorno", rotulo: "filter.outline", url: "outline" },
  { valor: "preenchido", rotulo: "filter.filled", url: "filled" },
];
// Tons de pele do Fluent Emoji, pela ordem do Unicode (o padrão primeiro)
const TONS_DE_PELE = ["default", "light", "medium-light", "medium", "medium-dark", "dark"];
const SUFIXO_DE_TOM = /-(light|medium-light|medium|medium-dark|dark)$/;
const PESOS_PHOSPHOR = ["regular", "thin", "light", "bold", "fill", "duotone"];

// Quem fez cada conjunto e sob que licença: mostrado em "Origem e licença" no
// menu de cada card e na página de Licenças
export const ORIGENS = {
  emoji: { autor: "Unicode Consortium · unicode-emoji-json (Muan)", licenca: "MIT", site: "https://github.com/muan/unicode-emoji-json", textoLicenca: "https://github.com/muan/unicode-emoji-json/blob/main/LICENSE" },
  lucide: { autor: "Lucide Contributors", licenca: "ISC", site: "https://lucide.dev", textoLicenca: "https://lucide.dev/license" },
  tabler: { autor: "Paweł Kuna", licenca: "MIT", site: "https://tabler.io/icons", textoLicenca: "https://github.com/tabler/tabler-icons/blob/main/LICENSE" },
  feather: { autor: "Cole Bemis", licenca: "MIT", site: "https://feathericons.com", textoLicenca: "https://github.com/feathericons/feather/blob/main/LICENSE" },
  bootstrap: { autor: "The Bootstrap Authors", licenca: "MIT", site: "https://icons.getbootstrap.com", textoLicenca: "https://github.com/twbs/icons/blob/main/LICENSE" },
  heroicons: { autor: "Refactoring UI Inc. (Tailwind Labs)", licenca: "MIT", site: "https://heroicons.com", textoLicenca: "https://github.com/tailwindlabs/heroicons/blob/master/LICENSE" },
  iconoir: { autor: "Luca Burgio", licenca: "MIT", site: "https://iconoir.com", textoLicenca: "https://github.com/iconoir-icons/iconoir/blob/main/LICENSE" },
  remix: { autor: "Remix Design", licenca: "Apache-2.0", site: "https://remixicon.com", textoLicenca: "https://github.com/Remix-Design/RemixIcon/blob/master/License" },
  linemd: { autor: "Vjacheslav Trushkin", licenca: "MIT", site: "https://github.com/cyberalien/line-md", textoLicenca: "https://github.com/cyberalien/line-md/blob/main/license.txt" },
  fluentemoji: { autor: "Microsoft Corporation", licenca: "MIT", site: "https://github.com/microsoft/fluentui-emoji", textoLicenca: "https://github.com/microsoft/fluentui-emoji/blob/main/LICENSE" },
  simpleicons: { autor: "Simple Icons Collaborators", licenca: "CC0-1.0", site: "https://simpleicons.org", textoLicenca: "https://github.com/simple-icons/simple-icons/blob/develop/LICENSE.md" },
  phosphor: { autor: "Phosphor Icons (Helena Zhang, Tobias Fried)", licenca: "MIT", site: "https://phosphoricons.com", textoLicenca: "https://github.com/phosphor-icons/core/blob/main/LICENSE" },
  spinners: { autor: "Utkarsh Verma", licenca: "MIT", site: "https://github.com/n3r4zzurr0/svg-spinners", textoLicenca: "https://github.com/n3r4zzurr0/svg-spinners/blob/main/LICENSE" },
  iconlibrary: { autor: null, licenca: "MIT", site: "https://iconlibrary.io", textoLicenca: "https://github.com/andremendesferreira/icon-library/blob/main/LICENSE" },
};

const iconify = (pacote, versao) => `https://unpkg.com/@iconify-json/${pacote}@${versao}/icons.json`;

// Ícone de traço do Iconify: cada forma traz o próprio stroke-width (1,5 no
// Heroicons e no Iconoir). Sem ele, a espessura vem da tag de fora, que o
// controle "Traço" da página ajusta como no Lucide.
const semTracoProprio = (corpo) => corpo.replace(/\sstroke-width="[^"]*"/g, "");

// Itens de um icons.json do Iconify. classificar(nome, icone) diz o nome
// mostrado, a variante e se é de traço; null pula o ícone.
function doIconify(dados, classificar) {
  const largura = dados?.width ?? 24;
  const altura = dados?.height ?? 24;
  const itens = [];
  for (const [nome, icone] of Object.entries(dados?.icons ?? {})) {
    if (icone.hidden) continue;
    const jeito = classificar(nome, icone);
    if (!jeito) continue;
    const w = icone.width ?? largura;
    const h = icone.height ?? altura;
    itens.push({
      nome: jeito.nome,
      tipo: "svg",
      // Animação SMIL no SVG: a grade a toca só com o mouse em cima, e o
      // editor, o scratchpad e o PNG recebem o último quadro (animacao.js)
      animado: /<(?:animate|set|animateTransform|animateMotion)[\s/>]/.test(icone.body),
      variante: jeito.variante,
      tags: jeito.tags ?? [],
      grupo: jeito.grupo,
      ...(jeito.marca && { marca: jeito.marca }),
      // Nome no endereço da API (/icon/<conjunto>/<slug>.svg), quando o do
      // pacote não é o nome mostrado (Simple Icons: "Node.js" → nodedotjs)
      ...(jeito.slug && { slug: jeito.slug }),
      svg:
        jeito.traco && w === 24 && h === 24
          ? envelopeTraco(semTracoProprio(icone.body))
          : envelopePreenchido(icone.body, `0 0 ${w} ${h}`),
    });
  }
  return itens;
}

// O endereço curto de uma marca no Simple Icons ("Node.js" → nodedotjs), como
// o titleToSlug do próprio pacote, para quem não traz o slug escrito
const TROCAS_DO_SLUG = { "+": "plus", ".": "dot", "&": "and", "đ": "d", "ħ": "h", "ı": "i", "ĸ": "k", "ŀ": "l", "ł": "l", "ß": "ss", "ŧ": "t" };
export function slugDaMarca(titulo) {
  return String(titulo)
    .toLowerCase()
    .replace(/[+.&đħıĸŀłßŧ]/g, (c) => TROCAS_DO_SLUG[c])
    .normalize("NFD")
    .replace(/[^a-z0-9]/g, "");
}

// Categoria vinda de json/icons-categories.json, pelo nome-base do ícone
const categoriaDe = (categorias, conjunto, base) =>
  categorias?.[conjunto]?.[base]?.[0] || (categorias ? "others" : porLetra(base));

const porLetra = (nome) => {
  const letra = nome.trim()[0]?.toUpperCase() || "#";
  return /[A-Z]/.test(letra) ? letra : "#";
};

// Palavras-chave para a busca ("delete" acha trash). Opcionais e "extra": se
// não chegarem, a busca segue só pelo nome e as categorias não mudam.
const TAGS_LOCAIS = { endereco: "json/icons-tags.json", opcional: true, extra: true };

function envelopeTraco(conteudo) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${conteudo}</svg>`;
}

function envelopePreenchido(conteudo, viewBox) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="${viewBox}" fill="currentColor">${conteudo}</svg>`;
}

export const FONTES = {
  emoji: {
    rotulo: "Emoji (Unicode)",
    rotuloGrupo: "categories.all",
    url: `https://unpkg.com/unicode-emoji-json@${VERSOES.emoji}/data-by-emoji.json`,
    detectaGlifo: true,
    montar: (dados) =>
      Object.entries(dados).map(([char, info]) => ({
        nome: info.slug.replace(/_/g, " "),
        tipo: "emoji",
        char,
        grupo: info.group || "Sem grupo",
        versao: info.emoji_version || info.unicode_version || "",
      })),
  },
  lucide: {
    rotulo: "Lucide",
    // Ícones de traço que herdam a cor do texto: espessura e cor ajustáveis
    temTraco: true,
    temCor: true,
    rotuloGrupo: "categories.all",
    rotuloGrupoAlternativo: "letters.all",
    url: [
      `https://unpkg.com/lucide-static@${VERSOES.lucide}/icon-nodes.json`,
      { endereco: "https://lucide.dev/api/categories", opcional: true },
      { endereco: `https://unpkg.com/lucide-static@${VERSOES.lucide}/tags.json`, opcional: true, extra: true },
    ],
    montar: ([icones, categorias, tags]) =>
      Object.entries(icones).map(([nome, nos]) => ({
        nome: nome.replace(/-/g, " "),
        tipo: "svg",
        editavel: true,
        tags: tags?.[nome] ?? [],
        grupo: categorias
          ? categorias[nome]?.[0] || "without category"
          : porLetra(nome),
        svg: envelopeTraco(
          nos
            .map(
              ([tag, atributos]) =>
                `<${tag} ${Object.entries(atributos)
                  .map(([chave, valor]) => `${chave}="${valor}"`)
                  .join(" ")}/>`,
            )
            .join(""),
        ),
      })),
  },
  // Tabler Icons (MIT): contorno na mesma grade e traço do Lucide, e uma parte
  // também preenchida. icons.json traz a categoria e as palavras-chave
  tabler: {
    rotulo: "Tabler",
    temTraco: true,
    temCor: true,
    // Uns mil ícones têm também a versão preenchida: filtro contorno/preenchido
    temVariantes: true,
    rotuloGrupo: "categories.all",
    rotuloGrupoAlternativo: "letters.all",
    url: [
      `https://unpkg.com/@tabler/icons@${VERSOES.tabler}/tabler-nodes-outline.json`,
      `https://unpkg.com/@tabler/icons@${VERSOES.tabler}/tabler-nodes-filled.json`,
      { endereco: `https://unpkg.com/@tabler/icons@${VERSOES.tabler}/icons.json`, opcional: true },
    ],
    montar: ([contornos, preenchidos, dados]) => {
      const nos = (lista) =>
        lista.map(([tag, atributos]) => `<${tag} ${Object.entries(atributos).map(([k, v]) => `${k}="${v}"`).join(" ")}/>`).join("");
      const comum = (nome) => ({
        tipo: "svg",
        // Algumas palavras-chave vêm como número ("3d", 404): tudo vira texto
        tags: (dados?.[nome]?.tags ?? []).map(String),
        // As categorias do Tabler vêm com maiúscula ("Buildings"); as do
        // Lucide, em minúsculas: ficam iguais na lista de categorias
        grupo: dados ? (dados[nome]?.category || "others").toLowerCase() : porLetra(nome),
      });
      return [
        ...Object.entries(contornos).map(([nome, lista]) => ({
          ...comum(nome),
          nome: nome.replace(/-/g, " "),
          // "editavel" só abre o Lucide Studio (Lucide e Feather); o editor
          // da página abre qualquer conjunto vetorial
          variante: "contorno",
          svg: envelopeTraco(nos(lista)),
        })),
        ...Object.entries(preenchidos).map(([nome, lista]) => ({
          ...comum(nome),
          nome: `${nome.replace(/-/g, " ")} filled`,
          variante: "preenchido",
          svg: envelopePreenchido(nos(lista), "0 0 24 24"),
        })),
      ];
    },
  },
  feather: {
    rotulo: "Feather",
    temTraco: true,
    temCor: true,
    rotuloGrupo: "categories.all",
    rotuloGrupoAlternativo: "letters.all",
    url: [
      `https://unpkg.com/feather-icons@${VERSOES.feather}/dist/icons.json`,
      { endereco: "json/icons-categories.json", opcional: true },
      TAGS_LOCAIS,
    ],
    montar: ([icones, categorias, tags]) =>
      Object.entries(icones).map(([nome, conteudo]) => ({
        nome: nome.replace(/-/g, " "),
        tipo: "svg",
        editavel: true,
        tags: tags?.feather?.[nome] ?? [],
        grupo:
          categorias?.feather?.[nome]?.[0] ||
          (categorias ? "others" : porLetra(nome)),
        svg: envelopeTraco(conteudo),
      })),
  },
  bootstrap: {
    rotulo: "Bootstrap",
    // Preenchidos: só a cor é ajustável
    temCor: true,
    // Muitos ícones têm as duas versões ("heart" e "heart-fill"): dá para
    // filtrar só contorno ou só preenchido
    temVariantes: true,
    rotuloGrupo: "categories.all",
    rotuloGrupoAlternativo: "letters.all",
    url: [
      {
        endereco: `https://unpkg.com/bootstrap-icons@${VERSOES.bootstrap}/bootstrap-icons.svg`,
        resposta: "texto",
      },
      { endereco: "json/icons-categories.json", opcional: true },
      TAGS_LOCAIS,
    ],
    montar: ([sprite, categorias, tags]) =>
      [
        ...new DOMParser()
          .parseFromString(sprite, "image/svg+xml")
          .querySelectorAll("symbol"),
      ].map((simbolo) => ({
        nome: simbolo.id.replace(/-/g, " "),
        tipo: "svg",
        tags: tags?.bootstrap?.[simbolo.id] ?? [],
        variante: /-fill$/.test(simbolo.id) ? "preenchido" : "contorno",
        grupo:
          categorias?.bootstrap?.[simbolo.id]?.[0] ||
          (categorias ? "others" : porLetra(simbolo.id)),
        svg: envelopePreenchido(
          simbolo.innerHTML.replace(
            /\s*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g,
            "",
          ),
          simbolo.getAttribute("viewBox") || "0 0 24 24",
        ),
      })),
  },
  // Heroicons (MIT, do Tailwind): contorno de traço em 24 e preenchido em
  // 24 (solid), 20 (mini) e 16 (micro)
  heroicons: {
    rotulo: "Heroicons",
    temTraco: true,
    temCor: true,
    temVariantes: true,
    rotuloGrupo: "categories.all",
    rotuloGrupoAlternativo: "letters.all",
    url: [
      iconify("heroicons", VERSOES.heroicons),
      { endereco: "json/icons-categories.json", opcional: true },
    ],
    montar: ([dados, categorias]) =>
      doIconify(dados, (nome, icone) => {
        const solido = /^(.*?)-(?:(\d+)-)?solid$/.exec(nome);
        const base = solido ? solido[1] : nome;
        const grupo = categoriaDe(categorias, "heroicons", base);
        if (!solido) return { nome: base.replace(/-/g, " "), variante: "contorno", traco: true, grupo };
        const tamanho = icone.width ?? dados.width;
        const sufixo = tamanho === 20 ? "mini" : tamanho === 16 ? "micro" : "solid";
        return { nome: `${base.replace(/-/g, " ")} ${sufixo}`, variante: "preenchido", grupo };
      }),
  },
  // Iconoir (MIT): traço na grade 24, como o Lucide, e uma parte preenchida
  iconoir: {
    rotulo: "Iconoir",
    temTraco: true,
    temCor: true,
    temVariantes: true,
    rotuloGrupo: "categories.all",
    rotuloGrupoAlternativo: "letters.all",
    url: [
      iconify("iconoir", VERSOES.iconoir),
      { endereco: "json/icons-categories.json", opcional: true },
    ],
    montar: ([dados, categorias]) =>
      doIconify(dados, (nome, icone) => {
        const solido = nome.endsWith("-solid");
        const base = solido ? nome.slice(0, -6) : nome;
        const grupo = categoriaDe(categorias, "iconoir", base);
        // Uns poucos ícones "regulares" não têm traço nenhum: vão como estão
        const traco = !solido && /stroke="currentColor"/.test(icone.body);
        return {
          nome: solido ? `${base.replace(/-/g, " ")} solid` : base.replace(/-/g, " "),
          variante: solido ? "preenchido" : "contorno",
          traco,
          grupo,
        };
      }),
  },
  // Remix Icon (Apache-2.0): pares -line (contorno) e -fill (preenchido),
  // desenhados como preenchimento; as categorias são as pastas do pacote
  remix: {
    rotulo: "Remix Icon",
    temCor: true,
    temVariantes: true,
    rotuloGrupo: "categories.all",
    rotuloGrupoAlternativo: "letters.all",
    url: [
      iconify("ri", VERSOES.remix),
      { endereco: "json/icons-categories.json", opcional: true },
    ],
    montar: ([dados, categorias]) =>
      doIconify(dados, (nome) => {
        const base = nome.replace(/-(line|fill)$/, "");
        return {
          nome: nome.replace(/-/g, " "),
          variante: nome.endsWith("-fill") ? "preenchido" : "contorno",
          grupo: categoriaDe(categorias, "remix", base),
        };
      }),
  },
  // Phosphor (MIT): cada ícone em seis pesos (regular, thin, light, bold,
  // fill, duotone), desenhados como preenchimento. Abre no peso regular;
  // o filtro troca o peso. Tags e categorias vêm de json/ (npm run tags e
  // npm run generate, lidos de @phosphor-icons/core)
  phosphor: {
    rotulo: "Phosphor",
    temCor: true,
    temVariantes: true,
    variantes: PESOS_PHOSPHOR.map((peso) => ({ valor: peso, rotulo: `filter.weight.${peso}`, url: peso })),
    varianteInicial: "regular",
    rotuloGrupo: "categories.all",
    rotuloGrupoAlternativo: "letters.all",
    url: [
      iconify("ph", VERSOES.phosphor),
      { endereco: "json/icons-categories.json", opcional: true },
      TAGS_LOCAIS,
    ],
    montar: ([dados, categorias, tags]) =>
      doIconify(dados, (nome) => {
        const peso = /-(thin|light|bold|fill|duotone)$/.exec(nome)?.[1] ?? "regular";
        const base = peso === "regular" ? nome : nome.slice(0, -(peso.length + 1));
        return {
          nome: peso === "regular" ? base.replace(/-/g, " ") : `${base.replace(/-/g, " ")} ${peso}`,
          variante: peso,
          tags: tags?.phosphor?.[base] ?? [],
          grupo: categoriaDe(categorias, "phosphor", base),
        };
      }),
  },
  // Simple Icons (CC0): logotipos de marcas. Cada um traz a marca, a cor
  // oficial, a fonte do desenho, as diretrizes e, às vezes, uma licença
  // própria (data/simple-icons.json), mostrados em "Origem e licença". Só
  // entram os que ainda estão nesse arquivo: o Simple Icons retira logos a
  // pedido dos donos, e o pacote do Iconify guarda os retirados.
  simpleicons: {
    rotulo: "Simple Icons",
    temCor: true,
    rotuloGrupo: "letters.all",
    url: [
      iconify("simple-icons", VERSOES.simpleicons),
      `https://unpkg.com/simple-icons@${VERSOES.simpleiconsDados}/data/simple-icons.json`,
    ],
    montar: ([dados, marcas]) => {
      const porSlug = new Map((Array.isArray(marcas) ? marcas : []).map((m) => [m.slug || slugDaMarca(m.title), m]));
      return doIconify(dados, (nome) => {
        const m = porSlug.get(nome);
        if (!m) return null;
        const apelidos = [...(m.aliases?.aka ?? []), ...(m.aliases?.dup ?? []).map((d) => d.title), ...Object.values(m.aliases?.loc ?? {})];
        return {
          nome: m.title,
          slug: nome,
          tags: [nome, ...apelidos].map((t) => String(t).toLowerCase()),
          grupo: porLetra(m.title),
          marca: {
            titulo: m.title,
            cor: /^[0-9a-f]{6}$/i.test(m.hex ?? "") ? `#${m.hex}` : null,
            fonte: m.source ?? null,
            diretrizes: m.guidelines ?? null,
            licenca: m.license?.type ?? null,
            licencaUrl: m.license ? (m.license.url ?? `https://spdx.org/licenses/${m.license.type}.html`) : null,
          },
        };
      });
    },
  },
  // Fluent Emoji (MIT, Microsoft): emojis coloridos em SVG, o mesmo desenho em
  // qualquer sistema. Coloridos: o controle de cor não vale. Os tons de pele
  // são variantes (abre no tom padrão); categorias e o caractere de cada um
  // vêm do metadata.json e do chars.json do pacote
  fluentemoji: {
    rotulo: "Fluent Emoji",
    temVariantes: true,
    variantes: TONS_DE_PELE.map((tom) => ({ valor: tom, rotulo: `filter.tone.${tom}`, url: tom })),
    varianteInicial: "default",
    rotuloGrupo: "categories.all",
    rotuloGrupoAlternativo: "letters.all",
    url: [
      iconify("fluent-emoji-flat", VERSOES.fluentemoji),
      { endereco: `https://unpkg.com/@iconify-json/fluent-emoji-flat@${VERSOES.fluentemoji}/metadata.json`, opcional: true },
      { endereco: `https://unpkg.com/@iconify-json/fluent-emoji-flat@${VERSOES.fluentemoji}/chars.json`, opcional: true, extra: true },
    ],
    montar: ([dados, metadados, caracteres]) => {
      const categoria = new Map();
      for (const [nome, lista] of Object.entries(metadados?.categories ?? {}))
        for (const icone of lista) categoria.set(icone, nome.toLowerCase());
      const caractere = new Map();
      for (const [codigo, nome] of Object.entries(caracteres ?? {})) {
        try {
          caractere.set(nome, String.fromCodePoint(...codigo.split("-").map((h) => parseInt(h, 16))));
        } catch {}
      }
      return doIconify(dados, (nome) => {
        const tom = SUFIXO_DE_TOM.exec(nome)?.[1] ?? "default";
        const base = tom === "default" ? nome : nome.slice(0, -(tom.length + 1));
        const char = caractere.get(nome);
        return {
          nome: nome.replace(/-/g, " "),
          variante: tom,
          // Colar o emoji na busca acha o desenho
          tags: char ? [char] : [],
          grupo: categoria.get(nome) ?? categoria.get(base) ?? (metadados ? "others" : porLetra(nome)),
        };
      });
    },
  },
  // Line MD (MIT): ícones de linha animados, que se desenham. Variantes
  // twotone (com fundo suave), filled e loop (animação contínua)
  linemd: {
    rotulo: "Line MD",
    temTraco: true,
    temCor: true,
    temVariantes: true,
    rotuloGrupo: "letters.all",
    url: iconify("line-md", VERSOES.linemd),
    montar: (dados) =>
      doIconify(dados, (nome, icone) => ({
        nome: nome.replace(/-/g, " "),
        variante: /-filled(-|$)/.test(nome) ? "preenchido" : "contorno",
        traco: /stroke="currentColor"/.test(icone.body),
        grupo: porLetra(nome),
      })),
  },
  // SVG Spinners (MIT): indicadores de carregamento animados
  spinners: {
    rotulo: "SVG Spinners",
    temCor: true,
    rotuloGrupo: "letters.all",
    url: iconify("svg-spinners", VERSOES.spinners),
    montar: (dados) =>
      doIconify(dados, (nome) => ({ nome: nome.replace(/-/g, " "), grupo: porLetra(nome) })),
  },
  // Fonte da comunidade: ícones enviados por apoiadores e aprovados (MIT).
  // Sem banco no servidor, a lista vem vazia.
  iconlibrary: {
    rotulo: "Iconlibrary",
    temCor: true,
    // Mensagem quando o conjunto ainda não tem nenhum ícone aprovado
    vazio: "iconlibrary.empty",
    rotuloGrupo: "categories.all",
    url: "api/iconlibrary/icons",
    montar: (dados) =>
      (dados?.icons ?? []).map((icone) => ({
        nome: icone.name,
        tipo: "svg",
        grupo: icone.categories[0],
        categorias: icone.categories,
        tags: icone.categories,
        autor: icone.author,
        svg: icone.svg,
      })),
  },
};
