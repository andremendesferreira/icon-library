import { fecharAoClicarFora } from "./dialogo.js";
import { escapar } from "./html.js";
import { t } from "../i18n/i18n.js";

const porId = (id) => document.getElementById(id);

// Só endereços http(s) viram link: os dados de marca vêm de fora (Simple Icons)
const seguro = (url) => (/^https?:\/\//i.test(url ?? "") ? url : null);
const link = (url, texto) =>
  seguro(url)
    ? `<a href="${escapar(url)}" target="_blank" rel="noopener noreferrer">${escapar(texto)}</a>`
    : escapar(texto);

// Janela "Origem e licença" (menu ⋯ de cada card): de que conjunto veio o
// ícone, quem o fez, a licença e, nos logotipos, de quem é a marca.
export class OrigemView {
  janela = porId("origin");
  titulo = porId("origin-name");
  dados = porId("origin-data");
  marca = porId("origin-brand");

  constructor() {
    porId("origin-close").addEventListener("click", () => this.janela.close());
    fecharAoClicarFora(this.janela);
  }

  // item: o ícone; conjunto: { rotulo }; origem: ORIGENS[conjunto] em iconSets.js
  abrir(item, conjunto, origem) {
    this.titulo.textContent = item.nome;
    const linhas = [[t("origin.set"), link(origem?.site, conjunto?.rotulo ?? "")]];
    const autor = item.autor ?? origem?.autor;
    if (autor) linhas.push([t("origin.author"), escapar(autor)]);
    // Ícone com licença própria (alguns logotipos do Simple Icons) vale mais
    // que a do conjunto
    const licenca = item.marca?.licenca ?? origem?.licenca;
    const textoLicenca = item.marca?.licenca ? item.marca.licencaUrl : origem?.textoLicenca;
    // "custom": termos próprios do dono do logotipo, no link
    if (licenca) linhas.push([t("origin.license"), link(textoLicenca, licenca === "custom" ? t("origin.customLicense") : licenca)]);
    if (item.marca?.cor && /^#[0-9a-f]{6}$/i.test(item.marca.cor))
      linhas.push([t("origin.color"), `<span class="origin__cor" style="background:${item.marca.cor}"></span> <code>${escapar(item.marca.cor)}</code>`]);
    if (item.marca?.fonte) linhas.push([t("origin.source"), link(item.marca.fonte, t("origin.sourceLink"))]);
    if (item.marca?.diretrizes) linhas.push([t("origin.guidelines"), link(item.marca.diretrizes, t("origin.guidelinesLink"))]);
    this.dados.innerHTML = linhas.map(([rotulo, valor]) => `<dt>${escapar(rotulo)}</dt><dd>${valor}</dd>`).join("");
    // Logotipos: o desenho pode ser livre, mas a marca continua do dono
    this.marca.hidden = !item.marca;
    if (item.marca) this.marca.textContent = t("origin.brandNote", { brand: item.marca.titulo ?? item.nome });
    if (!this.janela.open) this.janela.showModal();
  }
}
