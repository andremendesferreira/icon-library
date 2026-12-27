// Blocos de código das páginas de texto (gerados por scripts/build-pages.mjs):
// o botão de copiar põe o código na área de transferência e o de baixar salva
// um arquivo com ele. Os botões nascem escondidos, porque sem JavaScript não
// fazem nada; o aviso (role="status") diz aos leitores de tela o que houve.
{
  const aviso = document.querySelector(".codigo__aviso");
  const textoDe = (botao) => botao.closest(".codigo")?.querySelector("pre code")?.textContent ?? "";
  let relogio = 0;

  const avisar = (texto) => {
    if (!aviso) return;
    aviso.textContent = texto;
    clearTimeout(relogio);
    relogio = setTimeout(() => (aviso.textContent = ""), 2500);
  };

  document.addEventListener("click", async (evento) => {
    const copiar = evento.target.closest(".codigo [data-copiar]");
    if (copiar) {
      try {
        await navigator.clipboard.writeText(textoDe(copiar));
        copiar.classList.add("codigo__botao--feito");
        setTimeout(() => copiar.classList.remove("codigo__botao--feito"), 1500);
        avisar(aviso?.dataset.copiado ?? "");
      } catch {
        avisar(aviso?.dataset.erro ?? "");
      }
      return;
    }
    const baixar = evento.target.closest(".codigo [data-baixar]");
    if (baixar) {
      const endereco = URL.createObjectURL(new Blob([`${textoDe(baixar)}\n`], { type: "text/plain" }));
      const link = document.createElement("a");
      link.href = endereco;
      link.download = baixar.dataset.baixar;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(endereco), 1000);
    }
  });

  for (const acoes of document.querySelectorAll(".codigo__acoes")) acoes.hidden = false;
}
