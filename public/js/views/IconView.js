import { comIdsUnicos, escapar } from "./html.js";
import { congelarAnimacao } from "../models/animacao.js";
import { comAnimacao } from "../models/svgTools.js";
import { lista, numero, t } from "../i18n/i18n.js";

const porId = (id) => document.getElementById(id);

// Altura estimada de um card e espaço entre eles: reservam o lugar das
// categorias ainda não desenhadas, para a barra de rolagem já ter o tamanho certo
// Rolagem infinita: quantos cards entram de cada vez, e a que distância do
// fim da grade o próximo lote é pedido
const LOTE = 96;
const ANTECEDENCIA = "900px 0px";

const ICONE_MAIS =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
const ICONE_LAPIS =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
const ICONE_MENU =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';

// Tudo o que toca o DOM: desenha a página e avisa o controller das ações do
// usuário. Não guarda dados nem decide o que fazer com eles.
// Ícones animados na grade: aparecem parados (o quadro de models/animacao.js,
// sempre visível) e trocam pelo SVG animado com o mouse em cima ou o foco,
// que toca do começo. Quem pediu ao sistema menos movimento os vê parados.
const menosMovimento = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export class IconView {
  container = porId("emoji-container");
  loader = porId("loader");
  loaderTexto = porId("loader-text");
  searchBar = porId("search-bar");
  toast = porId("toast");
  seletor = porId("icon-set-button");
  seletorTexto = porId("icon-set-button-text");
  painelFontes = porId("icon-set-panel");
  botaoGrupos = porId("groups-button");
  botaoGruposTexto = porId("groups-button-text");
  painelGrupos = porId("groups-panel");
  gruposLista = porId("groups-list");
  gruposLimpar = porId("groups-clear");
  filtroVariante = porId("variant-filter");
  resumo = porId("summary");
  tamanho = porId("style-size");
  tamanhoValor = porId("style-size-value");
  traco = porId("style-stroke");
  tracoValor = porId("style-stroke-value");
  cor = porId("style-color");
  corValor = porId("style-color-value");
  estiloRestaurar = porId("style-reset");
  decorativo = porId("style-decorative");
  animacao = porId("style-animation");
  toastTimer = null;

  // Itens da grade atual, na ordem dos cards (data-i aponta para cá)
  itensGrade = [];
  acoes = null;
  observador = null;
  menu = null;
  itemDoMenu = null;

  constructor() {
    this.ligarPaineis();
    this.ligarGrade();
    this.criarMenu();
  }

  // ── Leitura dos controles ──────────────────────────────────────────────────
  get busca() {
    return this.searchBar.value;
  }

  set busca(valor) {
    this.searchBar.value = valor;
  }

  get variante() {
    return this.filtroVariante.querySelector("input:checked")?.value ?? "todos";
  }

  set variante(valor) {
    const opcao = this.filtroVariante.querySelector(`input[value="${CSS.escape(valor)}"]`) ?? this.filtroVariante.querySelector("input");
    opcao.checked = true;
  }

  // variantes: [{ valor, rotulo }] do conjunto (vazio esconde o filtro);
  // escolhida: a que fica marcada ("todos" quando não é uma delas)
  mostrarFiltroVariante(variantes, escolhida = this.variante) {
    this.filtroVariante.hidden = !variantes.length;
    if (!variantes.length) return;
    // Muitas opções (os pesos do Phosphor): pílulas soltas, que quebram linha
    this.filtroVariante.classList.toggle("variant-filter--muitas", variantes.length > 2);
    const opcoes = [{ valor: "todos", rotulo: "filter.all" }, ...variantes];
    const marcar = opcoes.some((o) => o.valor === escolhida) ? escolhida : "todos";
    this.filtroVariante.innerHTML = opcoes
      .map(({ valor, rotulo }) => `<label><input type="radio" name="variant" value="${escapar(valor)}"${valor === marcar ? " checked" : ""} /><span>${escapar(t(rotulo))}</span></label>`)
      .join("");
  }

  // Emojis que a fonte deste aparelho não desenha ficam sempre escondidos:
  // num menu, quem visita veria um quadrado vazio
  get apenasSuportados() {
    return true;
  }

  // ── Ações do usuário ───────────────────────────────────────────────────────
  focarBusca() {
    this.searchBar.focus();
    this.searchBar.select();
  }

  aoFiltrar(acao) {
    this.searchBar.addEventListener("input", acao);
    this.filtroVariante.addEventListener("change", acao);
  }

  // O nome escolhe só aquele conjunto (e fecha o painel)
  aoEscolherFonte(acao) {
    this.painelFontes.addEventListener("click", (evento) => {
      const opcao = evento.target.closest("[data-icon-set]");
      if (opcao) acao(opcao.dataset.iconSet);
    });
  }

  // A caixa ao lado do nome junta (ou tira) o conjunto dos já escolhidos
  aoSomarFonte(acao) {
    this.painelFontes.addEventListener("change", (evento) => {
      const caixa = evento.target.closest("[data-somar]");
      if (caixa) acao(caixa.dataset.somar, caixa.checked);
    });
  }

  aoAlternarGrupo(acao) {
    this.gruposLista.addEventListener("change", (evento) => {
      acao(evento.target.value, evento.target.checked);
    });
  }

  aoLimparGrupos(acao) {
    this.gruposLimpar.addEventListener("click", acao);
  }

  aoMudarEstilo(acao) {
    this.tamanho.addEventListener("input", () =>
      acao({ tamanho: Number(this.tamanho.value) }),
    );
    this.traco.addEventListener("input", () =>
      acao({ traco: Number(this.traco.value) }),
    );
    this.cor.addEventListener("input", () => acao({ cor: this.cor.value }));
    this.decorativo.addEventListener("change", () => acao({ decorativo: this.decorativo.checked }));
    this.animacao.addEventListener("change", () => acao({ animacao: this.animacao.value || null }));
  }

  aoRestaurarEstilo(acao) {
    this.estiloRestaurar.addEventListener("click", acao);
  }

  // ── Painéis (conjunto e categorias) ────────────────────────────────────────
  // Abrir, fechar e navegar pelo teclado é comportamento só de interface.
  ligarPaineis() {
    this.botaoGrupos.addEventListener("click", (evento) => {
      evento.stopPropagation();
      this.abrirPainelFontes(false);
      this.abrirPainelGrupos(this.painelGrupos.hidden);
    });
    this.painelGrupos.addEventListener("click", (evento) =>
      evento.stopPropagation(),
    );
    this.seletor.addEventListener("click", (evento) => {
      evento.stopPropagation();
      this.abrirPainelGrupos(false);
      this.abrirPainelFontes(this.painelFontes.hidden);
    });
    this.painelFontes.addEventListener("click", (evento) => {
      evento.stopPropagation();
      // "Desmarcar todos": só as caixas mudam; a grade continua com todos
      // até a pessoa marcar o primeiro conjunto que quer (ou fechar o painel)
      if (!evento.target.closest("[data-desmarcar]")) return;
      this.marcarCaixas([]);
      this.painelFontes.querySelector("[data-somar]")?.focus();
    });
    // Setas percorrem os nomes e as caixas, na ordem do painel
    this.painelFontes.addEventListener("keydown", (evento) => {
      if (evento.key !== "ArrowDown" && evento.key !== "ArrowUp") return;
      evento.preventDefault();
      const opcoes = [...this.painelFontes.querySelectorAll("[data-icon-set], [data-desmarcar]:not([hidden]), [data-somar]")];
      const atual = opcoes.indexOf(document.activeElement);
      const passo = evento.key === "ArrowDown" ? 1 : -1;
      opcoes[(atual + passo + opcoes.length) % opcoes.length].focus();
    });
    document.addEventListener("click", () => {
      this.abrirPainelGrupos(false);
      this.abrirPainelFontes(false);
      this.fecharMenu();
    });
    // "/" em qualquer lugar da página leva à busca, como em outros sites de
    // ícones e no GitHub (menos ao digitar num campo ou com uma janela aberta)
    document.addEventListener("keydown", (evento) => {
      if (evento.key !== "/" || evento.ctrlKey || evento.metaKey || evento.altKey) return;
      if (evento.target.closest?.("input, textarea, select, [contenteditable]")) return;
      if (document.querySelector("dialog[open]") || this.searchBar.disabled) return;
      evento.preventDefault();
      this.focarBusca();
    });
    document.addEventListener("keydown", (evento) => {
      if (evento.key !== "Escape") return;
      const fontesAberto = !this.painelFontes.hidden;
      this.abrirPainelGrupos(false);
      this.abrirPainelFontes(false);
      this.fecharMenu();
      if (fontesAberto) this.seletor.focus();
    });
  }

  abrirPainelGrupos(aberto) {
    this.painelGrupos.hidden = !aberto;
    this.botaoGrupos.setAttribute("aria-expanded", String(aberto));
  }

  abrirPainelFontes(aberto) {
    this.painelFontes.hidden = !aberto;
    this.seletor.setAttribute("aria-expanded", String(aberto));
    // Fechou depois de "Desmarcar todos" sem marcar nada: as caixas voltam
    // ao que está na tela
    if (!aberto && this.escolhidas && !this.caixasMarcadas().length) this.marcarCaixas(this.escolhidas);
    if (aberto) {
      // O primeiro escolhido (ou "Todos os conjuntos")
      const marcada = this.painelFontes.querySelector("[data-somar]:checked");
      const opcao =
        marcada?.closest(".icon-set__linha")?.querySelector("[data-icon-set]") ||
        this.painelFontes.querySelector("[data-icon-set]");
      opcao?.focus();
    }
  }

  // ── Seletor de conjunto ────────────────────────────────────────────────────
  // Botão + painel, no lugar do antigo <select>. Nada é carregado até a escolha.
  // Cada conjunto tem o nome (escolhe só ele) e uma caixa (junta aos já
  // escolhidos); "Todos os conjuntos" (todos: a chave dele) vem só com o nome.
  estadoInicial(fontes, { todos } = {}) {
    this.painelFontes.innerHTML = Object.entries(fontes)
      .map(([chave, fonte]) => {
        const nome = `<button type="button" class="icon-set__option" data-icon-set="${chave}">${escapar(fonte.rotulo)}</button>`;
        if (chave === todos) {
          const titulo = escapar(t("sets.clearAllTitle"));
          return `<div class="icon-set__linha icon-set__linha--todos">${nome}<button type="button" class="icon-set__desmarcar" data-desmarcar title="${titulo}" hidden>${escapar(t("sets.clearAll"))}</button></div>`;
        }
        const rotulo = escapar(t("sets.combine", { set: fonte.rotulo }));
        return `<div class="icon-set__linha"><input type="checkbox" class="icon-set__somar" data-somar="${chave}" aria-label="${rotulo}" title="${rotulo}" />${nome}</div>`;
      })
      .join("");
    this.botaoGrupos.disabled = true;
    this.searchBar.disabled = true;
    this.container.innerHTML =
      `<p class="empty">${escapar(t("grid.start"))}</p>`;
  }

  // escolhidas: as chaves marcadas (todas em "Todos"). focar: false quando a
  // escolha vem do endereço da página, não de um clique. fechar: false quando
  // a pessoa está marcando caixas (o painel fica aberto)
  marcarFonte(escolhidas, rotulo, { focar = true, fechar = true } = {}) {
    this.escolhidas = escolhidas;
    this.marcarCaixas(escolhidas);
    this.seletorTexto.textContent = rotulo;
    this.seletor.classList.add("icon-set__button--active");
    this.botaoGrupos.disabled = false;
    this.searchBar.disabled = false;
    if (!fechar) return;
    this.abrirPainelFontes(false);
    if (focar) this.seletor.focus();
  }

  // As caixas do seletor; "Desmarcar todos" só aparece com todas marcadas
  marcarCaixas(escolhidas) {
    const caixas = [...this.painelFontes.querySelectorAll("[data-somar]")];
    caixas.forEach((caixa) => {
      caixa.checked = escolhidas.includes(caixa.dataset.somar);
    });
    const desmarcar = this.painelFontes.querySelector("[data-desmarcar]");
    if (desmarcar) desmarcar.hidden = !caixas.length || !caixas.every((caixa) => caixa.checked);
  }

  // As chaves das caixas marcadas agora
  caixasMarcadas() {
    return [...this.painelFontes.querySelectorAll("[data-somar]:checked")].map((caixa) => caixa.dataset.somar);
  }

  // ── Personalização (tamanho, traço, cor) ───────────────────────────────────
  mostrarEstilo({ tamanho, traco, cor, decorativo, animacao }) {
    this.decorativo.checked = Boolean(decorativo);
    this.animacao.value = animacao ?? "";
    this.tamanho.value = tamanho;
    this.tamanhoValor.textContent = `${tamanho}px`;
    this.traco.value = traco;
    this.tracoValor.textContent = traco;
    // <input type="color"> não aceita "currentColor": mostra a cor do texto
    this.cor.value = cor || "#2c3e50";
    this.corValor.textContent = cor || t("style.textColor");
    // A prévia dos cards acompanha tamanho, traço e cor. O card cresce com o
    // ícone (no mínimo 96 px), e a grade refaz as colunas sozinha (CSS).
    this.container.style.setProperty("--icon-size", `${tamanho}px`);
    this.container.style.setProperty("--card-largura", `${Math.max(96, tamanho + 56)}px`);
    this.container.style.setProperty("--icon-stroke", traco);
    if (cor) this.container.style.setProperty("--icon-color", cor);
    else this.container.style.removeProperty("--icon-color");
  }

  // Emoji não tem traço nem cor; Bootstrap (preenchido) não tem traço
  habilitarEstilo({ traco, cor }) {
    this.traco.disabled = !traco;
    this.cor.disabled = !cor;
  }

  // ── Carregamento ───────────────────────────────────────────────────────────
  mostrarCarregando(rotulo, { todos = false } = {}) {
    this.limparGrade();
    this.loader.style.display = "";
    this.loaderTexto.style.color = "";
    this.loaderTexto.textContent = todos ? t("loading.all") : t("loading.set", { set: rotulo });
  }

  esconderCarregando() {
    this.loader.style.display = "none";
  }

  mostrarErro(mensagem) {
    this.loader.style.display = "";
    this.loaderTexto.textContent = t("loading.error", { message: mensagem });
    this.loaderTexto.style.color = "#e74c3c";
  }

  // ── Categorias ─────────────────────────────────────────────────────────────
  renderGrupos(contagem) {
    this.gruposLista.innerHTML = contagem
      .map(
        ([grupo, quantidade]) => `
        <label class="groups-menu__item">
            <input type="checkbox" value="${escapar(grupo)}">
            <span class="groups-menu__name">${escapar(grupo)}</span>
            <span class="groups-menu__count">${quantidade}</span>
        </label>`,
      )
      .join("");
  }

  desmarcarGrupos() {
    this.gruposLista.querySelectorAll("input").forEach((caixa) => {
      caixa.checked = false;
    });
  }

  atualizarRotuloGrupos(escolhidos, rotuloTodos) {
    const quantidade = escolhidos.size;
    this.botaoGruposTexto.textContent =
      quantidade === 0
        ? rotuloTodos
        : quantidade === 1
          ? [...escolhidos][0]
          : t("categories.count", { n: quantidade });
    this.botaoGrupos.classList.toggle(
      "groups-menu__button--active",
      quantidade > 0,
    );
  }

  // ── Resumo ─────────────────────────────────────────────────────────────────
  renderResumo({ total, emoji, semDesenho, versoes, todos, conjuntos }) {
    if (conjuntos) {
      this.resumo.innerHTML = t("summary.setsHtml", { total: numero(total), sets: escapar(lista(conjuntos)) });
      return;
    }
    if (todos) {
      this.resumo.innerHTML = t("summary.allHtml", { total: numero(total) });
      return;
    }
    if (!emoji) {
      this.resumo.innerHTML = t("summary.vectorHtml", { total: numero(total) });
      return;
    }
    this.resumo.innerHTML = semDesenho
      ? t("summary.emojiMissingHtml", {
          total: numero(total),
          missing: numero(semDesenho),
          versions: escapar(lista(versoes)),
        })
      : t("summary.emojiAllHtml", { total: numero(total) });
  }

  // ── Grade de ícones ────────────────────────────────────────────────────────
  // Só os títulos das categorias são criados de imediato; os cards de cada uma
  // nascem quando ela chega perto da tela. Com ~2000 ícones, criar tudo de uma
  // vez travava a página por um instante a cada busca.
  //
  // acoes: { aoClicar, aoClicarDireito, aoAdicionar, aoMenu, aoEditar }
  renderGrid(grupos, acoes) {
    this.limparGrade();
    this.acoes = acoes;
    if (!grupos.length) {
      if (acoes.semResultado) this.mostrarSemResultado(acoes.semResultado, acoes);
      else this.container.innerHTML = `<p class="empty">${escapar(t(acoes.vazio || "grid.empty"))}</p>`;
      return;
    }
    // Rolagem infinita: a página cresce em lotes de cards conforme a pessoa
    // desce. Um marcador no fim da grade pede o lote seguinte; uma categoria
    // maior que o lote continua na mesma seção.
    this.pendentes = grupos.map(([grupo, itens]) => ({ grupo, itens, feitos: 0 }));
    this.fim = document.createElement("div");
    this.fim.className = "grade-fim";
    this.container.append(this.fim);
    this.observador = new IntersectionObserver(
      (entradas) => {
        if (entradas.some((e) => e.isIntersecting)) this.proximoLote();
      },
      { rootMargin: ANTECEDENCIA },
    );
    this.proximoLote();
    this.observador.observe(this.fim);
  }

  // Acrescenta até LOTE cards, continuando de onde parou
  proximoLote() {
    let restante = LOTE;
    while (restante > 0 && this.pendentes.length) {
      const atual = this.pendentes[0];
      let grade = this.container.querySelector(`.group[data-grupo-n="${atual.n ?? -1}"] .emoji-grid`);
      if (!grade) {
        atual.n = this.secoes = (this.secoes ?? 0) + 1;
        const secao = document.createElement("section");
        secao.className = "group";
        secao.dataset.grupoN = String(atual.n);
        secao.innerHTML = `<h2 class="group__title">${escapar(atual.grupo)}<span class="group__count">${atual.itens.length}</span></h2><div class="emoji-grid"></div>`;
        this.fim.before(secao);
        grade = secao.querySelector(".emoji-grid");
      }
      const parte = atual.itens.slice(atual.feitos, atual.feitos + restante);
      let html = "";
      for (const item of parte) {
        html += this.htmlDoCard(item, this.itensGrade.length);
        this.itensGrade.push(item);
      }
      grade.insertAdjacentHTML("beforeend", html);
      atual.feitos += parte.length;
      restante -= parte.length;
      if (atual.feitos >= atual.itens.length) this.pendentes.shift();
    }
    if (!this.pendentes.length) {
      this.observador?.disconnect();
      this.fim?.remove();
    }
  }

  // Busca sem resultado: a frase, a dica do inglês e os caminhos possíveis
  mostrarSemResultado({ busca, comGrupos, outros }, acoes) {
    const botao = (acao, texto, extra = "") =>
      `<button type="button" class="empty__botao" data-vazio="${acao}"${extra}>${texto}</button>`;
    const titulo = busca ? t("grid.noMatch", { q: busca }) : t("grid.empty");
    const passos = [
      busca ? botao("busca", escapar(t("grid.clearSearch"))) : "",
      comGrupos ? botao("grupos", escapar(t("grid.allCategories"))) : "",
    ].join("");
    const conjuntos = outros
      .map(({ chave, rotulo, n }) =>
        botao("conjunto", `${escapar(rotulo)}${n ? ` <span class="empty__contagem">${n}</span>` : ""}`, ` data-conjunto="${escapar(chave)}"`),
      )
      .join("");
    this.container.innerHTML = `<div class="empty empty--acoes" role="status">
      <p class="empty__titulo">${escapar(titulo)}</p>
      ${busca ? `<p class="empty__dica">${escapar(t("grid.englishTip"))}</p>` : ""}
      ${passos ? `<div class="empty__botoes">${passos}</div>` : ""}
      ${conjuntos ? `<p class="empty__dica">${escapar(t("grid.otherSets", { q: busca }))}</p><div class="empty__botoes">${conjuntos}</div>` : ""}
    </div>`;
    this.container.querySelector(".empty--acoes").addEventListener("click", (evento) => {
      const alvo = evento.target.closest("[data-vazio]");
      if (!alvo) return;
      if (alvo.dataset.vazio === "busca") acoes.aoLimparBusca();
      else if (alvo.dataset.vazio === "grupos") acoes.aoLimparGrupos();
      else acoes.aoProcurarEm(alvo.dataset.conjunto);
    });
  }

  limparGrade() {
    this.observador?.disconnect();
    this.observador = null;
    this.pendentes = [];
    this.secoes = 0;
    this.itensGrade = [];
    this.container.innerHTML = "";
    this.fecharMenu();
  }

  htmlDoCard(item, indice) {
    const nome = escapar(item.nome);
    const versao = escapar(item.versao ?? "");
    const titulo =
      item.tipo === "svg"
        ? t("card.titleSvg")
        : item.suportado
          ? t("card.titleEmoji")
          : t("card.titleNoGlyph", { version: item.versao ?? "" });
    // Ícones da Iconlibrary trazem o crédito de quem publicou
    const credito = item.autor ? `\n${t("card.by", { author: item.autor })}` : "";
    const icone =
      item.tipo === "svg"
        ? `<span class="svg-icon">${comIdsUnicos(item.animado ? congelarAnimacao(item.svg) : item.svg)}</span>`
        : `<span class="emoji-char">${item.char}</span>`;
    // Ícones vetoriais abrem no editor; emoji é texto, não tem o que editar
    const editar =
      item.tipo === "svg"
        ? `<button type="button" class="emoji-card__action emoji-card__edit" title="${escapar(t("card.edit"))}" aria-label="${escapar(t("card.editLabel", { name: item.nome }))}">${ICONE_LAPIS}</button>`
        : "";
    return `<div class="emoji-card${item.suportado ? "" : " emoji-card--no-glyph"}${item.animado ? " emoji-card--animado" : ""}" data-i="${indice}" title="${escapar(titulo + credito)}">
        <div class="emoji-card__actions emoji-card__actions--start">${editar}</div>
        <div class="emoji-card__actions">
          <button type="button" class="emoji-card__action emoji-card__add" title="${escapar(t("card.add"))}" aria-label="${escapar(t("card.addLabel", { name: item.nome }))}">${ICONE_MAIS}</button>
          <button type="button" class="emoji-card__action emoji-card__more" title="${escapar(t("card.more"))}" aria-label="${escapar(t("card.moreLabel", { name: item.nome }))}" aria-haspopup="menu">${ICONE_MENU}</button>
        </div>
        ${icone}
        <span class="emoji-name">${nome}</span>
        ${item.suportado ? "" : `<span class="emoji-warning">${escapar(t("card.noGlyph", { version: item.versao ?? "" }))}</span>`}
      </div>`;
  }

  // A busca fica presa no topo (CSS sticky); presa, ganha uma sombra
  ligarBuscaFixa() {
    const caixa = this.searchBar.closest(".search-container");
    if (!caixa) return;
    const atualizar = () => caixa.classList.toggle("search-container--presa", caixa.getBoundingClientRect().top <= 0 && scrollY > 0);
    // O título de cada categoria gruda logo abaixo da busca
    const medir = () => document.documentElement.style.setProperty("--altura-busca", `${caixa.offsetHeight}px`);
    addEventListener("scroll", atualizar, { passive: true });
    addEventListener("resize", medir);
    new ResizeObserver(medir).observe(caixa);
    atualizar();
    medir();
  }

  // Um ouvinte para a grade inteira, em vez de três por card
  ligarGrade() {
    this.ligarBuscaFixa();
    // Ícones animados tocam com o mouse em cima ou com o foco do teclado
    const trocar = (evento, tocar) => {
      const card = evento.target?.closest?.(".emoji-card");
      // relatedTarget fora da página: o SVG que acabou de ser trocado
      if (!card || card.contains(evento.relatedTarget) || (evento.relatedTarget && !evento.relatedTarget.isConnected)) return;
      const item = this.itensGrade[Number(card.dataset.i)];
      const lugar = card.querySelector(".svg-icon");
      if (!item || !lugar) return;
      // Sem animação própria nem escolhida, nada a tocar
      const escolhida = this.animacao.value;
      if (!item.animado && !escolhida && card.dataset.tocando !== "1") return;
      // A troca do SVG embaixo do ponteiro dispara novos over/out: só muda
      // quando o estado muda de verdade
      if (tocar === (card.dataset.tocando === "1")) return;
      if (tocar && menosMovimento()) return;
      card.dataset.tocando = tocar ? "1" : "";
      const parado = item.animado ? congelarAnimacao(item.svg) : item.svg;
      const tocando = item.animado ? item.svg : comAnimacao(item.svg, escolhida);
      lugar.innerHTML = comIdsUnicos(tocar ? tocando : parado);
    };
    this.container.addEventListener("pointerover", (evento) => trocar(evento, true));
    this.container.addEventListener("pointerout", (evento) => trocar(evento, false));
    this.container.addEventListener("focusin", (evento) => trocar(evento, true));
    this.container.addEventListener("focusout", (evento) => trocar(evento, false));
    const itemDe = (alvo) => {
      const card = alvo.closest(".emoji-card");
      return card ? this.itensGrade[Number(card.dataset.i)] : null;
    };
    this.container.addEventListener("click", (evento) => {
      const item = itemDe(evento.target);
      if (!item || !this.acoes) return;
      if (evento.target.closest(".emoji-card__edit")) {
        this.acoes.aoEditar(item);
        return;
      }
      if (evento.target.closest(".emoji-card__add")) {
        this.acoes.aoAdicionar(item);
        return;
      }
      const botaoMenu = evento.target.closest(".emoji-card__more");
      if (botaoMenu) {
        evento.stopPropagation();
        this.alternarMenu(botaoMenu, item);
        return;
      }
      this.acoes.aoClicar(item);
    });
    this.container.addEventListener("contextmenu", (evento) => {
      const item = itemDe(evento.target);
      if (!item || !this.acoes) return;
      evento.preventDefault();
      this.acoes.aoClicarDireito(item);
    });
  }

  // ── Menu "⋯" do card (downloads e React) ──────────────────────────────────
  criarMenu() {
    this.menu = document.createElement("div");
    this.menu.className = "card-menu";
    this.menu.setAttribute("role", "menu");
    this.menu.hidden = true;
    this.menu.innerHTML = `
      <button type="button" role="menuitem" data-acao="svg">${escapar(t("menu.svg"))}</button>
      <button type="button" role="menuitem" data-acao="png">${escapar(t("menu.png"))}</button>
      <button type="button" role="menuitem" data-acao="react">${escapar(t("menu.react"))}</button>
      <button type="button" role="menuitem" data-acao="vue">${escapar(t("menu.vue"))}</button>
      <button type="button" role="menuitem" data-acao="svelte">${escapar(t("menu.svelte"))}</button>
      <button type="button" role="menuitem" data-acao="dataUri">${escapar(t("menu.dataUri"))}</button>
      <button type="button" role="menuitem" data-acao="css">${escapar(t("menu.css"))}</button>
      <button type="button" role="menuitem" data-acao="origem" class="card-menu__origem">${escapar(t("menu.origin"))}</button>`;
    document.body.appendChild(this.menu);
    this.menu.addEventListener("click", (evento) => {
      evento.stopPropagation();
      const opcao = evento.target.closest("[data-acao]");
      if (!opcao || !this.itemDoMenu) return;
      const item = this.itemDoMenu;
      this.fecharMenu();
      this.acoes.aoMenu(opcao.dataset.acao, item);
    });
    // Menu fixo na tela: some ao rolar, em vez de se descolar do card
    window.addEventListener("scroll", () => this.fecharMenu(), { passive: true });
  }

  alternarMenu(botao, item) {
    if (!this.menu.hidden && this.itemDoMenu === item) {
      this.fecharMenu();
      return;
    }
    this.itemDoMenu = item;
    this.menu.hidden = false;
    const caixa = botao.getBoundingClientRect();
    const largura = this.menu.offsetWidth;
    const altura = this.menu.offsetHeight;
    const esquerda = Math.min(
      Math.max(8, caixa.right - largura),
      window.innerWidth - largura - 8,
    );
    // Abre para cima quando não cabe abaixo do botão
    const topo =
      caixa.bottom + 4 + altura > window.innerHeight
        ? caixa.top - altura - 4
        : caixa.bottom + 4;
    this.menu.style.left = `${esquerda}px`;
    this.menu.style.top = `${topo}px`;
    this.menu.querySelector("button").focus({ preventScroll: true });
  }

  fecharMenu() {
    if (!this.menu || this.menu.hidden) return;
    this.menu.hidden = true;
    this.itemDoMenu = null;
  }

  // ── Aviso ──────────────────────────────────────────────────────────────────
  // acao (opcional): { rotulo, fazer } — um botão no aviso (Desfazer), que
  // então fica mais tempo na tela
  mostrarToast(mensagem, acao = null) {
    clearTimeout(this.toastTimer);
    // Uma janela modal (o editor) fica por cima de tudo: o aviso vai para
    // dentro dela enquanto estiver aberta
    const dono = document.querySelector("dialog[open]") || document.body;
    if (this.toast.parentElement !== dono) dono.appendChild(this.toast);
    this.toast.innerText = mensagem;
    if (acao) {
      const botao = document.createElement("button");
      botao.type = "button";
      botao.className = "toast__acao";
      botao.textContent = acao.rotulo;
      botao.addEventListener("click", () => {
        this.toast.className = "";
        acao.fazer();
      });
      this.toast.append(botao);
    }
    // Reinicia a animação mesmo se o aviso anterior ainda estava na tela
    this.toast.className = "";
    void this.toast.offsetWidth;
    this.toast.className = acao ? "show toast--acao" : "show";
    this.toastTimer = setTimeout(() => {
      this.toast.className = "";
    }, acao ? 6000 : 2500);
  }
}
