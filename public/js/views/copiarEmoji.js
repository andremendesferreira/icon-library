// Página "Emojis para copiar e colar": um clique num emoji copia o caractere
// e o aviso (role="status") diz o que foi copiado. Sem a área de
// transferência (página sem HTTPS, permissão negada), explica como copiar à mão.
{
  const aviso = document.querySelector(".emoji-copiar__aviso");
  let relogio = 0;
  document.addEventListener("click", async (evento) => {
    const botao = evento.target.closest("button[data-emoji]");
    if (!botao || !aviso) return;
    const emoji = botao.dataset.emoji;
    try {
      await navigator.clipboard.writeText(emoji);
      aviso.textContent = `${aviso.dataset.copiado} ${emoji}`;
      botao.classList.add("emoji-copiar--feito");
      clearTimeout(relogio);
      relogio = setTimeout(() => botao.classList.remove("emoji-copiar--feito"), 900);
    } catch {
      aviso.textContent = aviso.dataset.erro;
    }
  });
}

// Lista completa: o filtro procura no nome e nas palavras do CLDR (data-k),
// sem acento e sem diferença de maiúsculas, abre os grupos com resultado e
// diz quantos achou. Apagado o texto, cada grupo volta aberto ou fechado como
// estava antes de filtrar.
{
  const campo = document.getElementById("emoji-filtro");
  const resultado = document.querySelector(".emoji-filtro__resultado");
  if (campo && resultado) {
    const semAcento = (texto) => texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    const grupos = [...document.querySelectorAll(".emoji-grupo")].map((grupo) => ({
      grupo,
      itens: [...grupo.querySelectorAll("li")].map((li) => {
        const botao = li.querySelector("button");
        return { li, texto: semAcento(`${botao.textContent} ${botao.dataset.k ?? ""}`) };
      }),
    }));
    const formato = new Intl.NumberFormat(document.documentElement.lang || undefined);
    let relogio = 0;
    let filtrando = false;
    const filtrar = () => {
      const termos = semAcento(campo.value).trim().split(/\s+/).filter(Boolean);
      if (termos.length && !filtrando) for (const g of grupos) g.aberto = g.grupo.open;
      filtrando = termos.length > 0;
      let total = 0;
      for (const g of grupos) {
        const { grupo, itens } = g;
        let achados = 0;
        for (const { li, texto } of itens) {
          const mostra = termos.every((termo) => texto.includes(termo));
          li.hidden = !mostra;
          if (mostra) achados++;
        }
        grupo.hidden = termos.length > 0 && achados === 0;
        grupo.open = filtrando ? achados > 0 : (g.aberto ?? false);
        total += achados;
      }
      resultado.textContent = !termos.length
        ? ""
        : total === 1
          ? resultado.dataset.um
          : total
            ? resultado.dataset.achados.replace("{n}", formato.format(total))
            : resultado.dataset.nenhum;
    };
    campo.addEventListener("input", () => {
      clearTimeout(relogio);
      relogio = setTimeout(filtrar, 150);
    });
    campo.closest(".emoji-filtro").hidden = false;
  }
}
