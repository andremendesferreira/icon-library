// "Pague um café": confirmação no Stripe (simulado), código de apoiador,
// validade de 30 dias, limite de aparelhos e a API do servidor.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";

import cafe from "../scripts/coffee.js";
import servidor from "../scripts/server.js";

const { createCoffee, memoryStore, normalizeCode, DAYS, MAX_DEVICES } = cafe;
const DIA = 86400000;
const PAGO_EM = Date.UTC(2026, 9, 1) / 1000; // 1º/out/2026, em segundos (como o Stripe)

// Stripe de mentira: só conhece as sessões deste objeto
function stripeFalso(sessoes) {
  const chamadas = [];
  const fetch = async (url, opcoes) => {
    chamadas.push({ url, auth: opcoes.headers.Authorization });
    const id = decodeURIComponent(url.split("/").pop());
    const sessao = sessoes[id];
    if (!sessao) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => sessao };
  };
  return { fetch, chamadas };
}

const PAGA = { status: "complete", payment_status: "paid", created: PAGO_EM, amount_total: 300, currency: "usd", payment_link: "plink_1" };

function servico({ sessoes = { cs_test_pago123456: PAGA }, agora = PAGO_EM * 1000 + DIA, ...extra } = {}) {
  const stripe = stripeFalso(sessoes);
  return {
    stripe,
    cafe: createCoffee({
      stripeKey: "sk_test_x",
      paymentLink: "https://buy.stripe.com/test",
      store: memoryStore(),
      fetch: stripe.fetch,
      now: () => agora,
      ...extra,
    }),
  };
}

test("pagamento confirmado vira código válido por 30 dias a partir do pagamento", async () => {
  const { cafe: c, stripe } = servico();
  const r = await c.redeem("cs_test_pago123456");
  assert.match(r.code, /^CAFE-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(r.expires, new Date(PAGO_EM * 1000 + DAYS * DIA).toISOString());
  assert.equal(stripe.chamadas[0].auth, "Bearer sk_test_x");
  // Recarregar a página de agradecimento devolve o mesmo código, sem perguntar ao Stripe
  assert.deepEqual(await c.redeem("cs_test_pago123456"), r);
  assert.equal(stripe.chamadas.length, 1);
});

test("sessão não paga, desconhecida, de outro link ou malformada é recusada", async () => {
  const { cafe: c } = servico({
    sessoes: {
      cs_test_aberta12345: { ...PAGA, status: "open", payment_status: "unpaid" },
      cs_test_outrolink12: { ...PAGA, payment_link: "plink_2" },
    },
    paymentLinkId: "plink_1",
  });
  await assert.rejects(c.redeem("cs_test_aberta12345"), { status: 402, code: "not_paid" });
  await assert.rejects(c.redeem("cs_test_naoexiste1"), { status: 404, code: "unknown_session" });
  await assert.rejects(c.redeem("cs_test_outrolink12"), { status: 403, code: "other_payment" });
  await assert.rejects(c.redeem("'; DROP TABLE x"), { status: 400, code: "bad_session" });
});

test("pagamento de mais de 30 dias atrás não libera nada", async () => {
  const { cafe: c } = servico({ agora: PAGO_EM * 1000 + (DAYS + 1) * DIA });
  await assert.rejects(c.redeem("cs_test_pago123456"), { status: 410, code: "expired" });
});

test("código vale em outros aparelhos até o limite", async () => {
  const { cafe: c } = servico();
  const { code } = await c.redeem("cs_test_pago123456"); // 1º aparelho
  for (let i = 2; i <= MAX_DEVICES; i++) assert.equal((await c.claim(code)).code, code);
  await assert.rejects(c.claim(code), { status: 409, code: "too_many_devices" });
});

test("código é aceito com minúsculas, espaços e sem o prefixo", async () => {
  const { cafe: c } = servico();
  const { code } = await c.redeem("cs_test_pago123456");
  const corpo = code.slice(5).replace("-", "");
  assert.equal(normalizeCode(` ${corpo.toLowerCase()} `), code);
  assert.equal((await c.claim(corpo.toLowerCase())).code, code);
  await assert.rejects(c.claim("CAFE-AAAA-AAAA"), { status: 404, code: "invalid_code" });
  await assert.rejects(c.claim("xyz"), { status: 404, code: "invalid_code" });
});

test("código vencido não vale mais", async () => {
  let agora = PAGO_EM * 1000 + DIA;
  const { cafe: c } = servico({ now: () => agora });
  const { code } = await c.redeem("cs_test_pago123456");
  agora = PAGO_EM * 1000 + (DAYS + 1) * DIA;
  // Vencido é diferente de inexistente: a página oferece renovar o mesmo código
  await assert.rejects(c.claim(code), { status: 410, code: "code_expired" });
  assert.equal(await c.supporter(code), null);
});

// Renovação: o código vai no link do Stripe (client_reference_id)
const renovacao = (code, dias) => ({ ...PAGA, created: PAGO_EM + dias * 86400, client_reference_id: code });

test("renovar antes de vencer soma 30 dias ao fim do período, com o mesmo código", async () => {
  let agora = PAGO_EM * 1000 + DIA;
  const sessoes = { cs_test_pago123456: PAGA };
  const { cafe: c, stripe } = servico({ sessoes, now: () => agora });
  const { code } = await c.redeem("cs_test_pago123456");
  await c.claim(code);
  await c.claim(code);
  await assert.rejects(c.claim(code), { code: "too_many_devices" });

  agora = PAGO_EM * 1000 + 20 * DIA;
  sessoes.cs_test_renova12345 = renovacao(code.toLowerCase().replace(/-/g, " "), 20);
  const r = await c.redeem("cs_test_renova12345");
  assert.equal(r.code, code);
  assert.equal(r.expires, new Date(PAGO_EM * 1000 + 2 * DAYS * DIA).toISOString());
  // Recarregar a página não renova de novo nem pergunta ao Stripe
  const chamadas = stripe.chamadas.length;
  assert.deepEqual(await c.redeem("cs_test_renova12345"), r);
  assert.equal(stripe.chamadas.length, chamadas);
  // Os aparelhos recomeçam: quem pagou é o primeiro do novo período
  await c.claim(code);
  await c.claim(code);
  await assert.rejects(c.claim(code), { code: "too_many_devices" });
});

test("renovar depois de vencer conta 30 dias a partir do novo pagamento", async () => {
  let agora = PAGO_EM * 1000 + DIA;
  const sessoes = { cs_test_pago123456: PAGA };
  const { cafe: c } = servico({ sessoes, now: () => agora });
  const { code } = await c.redeem("cs_test_pago123456");
  agora = PAGO_EM * 1000 + 45 * DIA;
  assert.equal(await c.supporter(code), null);
  sessoes.cs_test_renova12345 = renovacao(code, 45);
  const r = await c.redeem("cs_test_renova12345");
  assert.equal(r.code, code);
  assert.equal(r.expires, new Date(PAGO_EM * 1000 + (45 + DAYS) * DIA).toISOString());
  assert.equal((await c.supporter(code)).code, code);
});

test("renovação com código desconhecido vira código novo; pagamento velho não renova", async () => {
  let agora = PAGO_EM * 1000 + DIA;
  const sessoes = { cs_test_pago123456: PAGA, cs_test_outro123456: renovacao("CAFE-ZZZZ-ZZZZ", 0) };
  const { cafe: c } = servico({ sessoes, now: () => agora });
  const { code } = await c.redeem("cs_test_pago123456");
  const outro = await c.redeem("cs_test_outro123456");
  assert.notEqual(outro.code, "CAFE-ZZZZ-ZZZZ");
  assert.notEqual(outro.code, code);

  agora = PAGO_EM * 1000 + 100 * DIA;
  sessoes.cs_test_velho123456 = renovacao(code, 40);
  await assert.rejects(c.redeem("cs_test_velho123456"), { status: 410, code: "expired" });
  assert.equal(await c.supporter(code), null);
});

// ── API do servidor ─────────────────────────────────────────────────────────
let base;
let instancia;
let desligado;
let baseDesligado;

before(async () => {
  instancia = servidor.createServer({ coffee: servico().cafe });
  desligado = servidor.createServer();
  await new Promise((r) => instancia.listen(0, "127.0.0.1", r));
  await new Promise((r) => desligado.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${instancia.address().port}`;
  baseDesligado = `http://127.0.0.1:${desligado.address().port}`;
});

after(() => {
  instancia.close();
  desligado.close();
});

const postar = (raiz, rota, corpo) =>
  fetch(`${raiz}${rota}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });

test("API: sem Stripe configurado o café fica desligado", async () => {
  assert.deepEqual(await (await fetch(`${baseDesligado}/api/coffee/config`)).json(), { enabled: false });
  assert.equal((await postar(baseDesligado, "/api/coffee/redeem", { session: "cs_test_pago123456" })).status, 503);
});

test("API: configuração, resgate e código em outro aparelho", async () => {
  const config = await (await fetch(`${base}/api/coffee/config`)).json();
  assert.deepEqual(config, { enabled: true, link: "https://buy.stripe.com/test", days: 30, devices: 3, price: "US$ 3" });

  const resgate = await postar(base, "/api/coffee/redeem", { session: "cs_test_pago123456" });
  assert.equal(resgate.status, 200);
  assert.equal(resgate.headers.get("cache-control"), "no-store");
  const { code } = await resgate.json();
  const outro = await postar(base, "/api/coffee/claim", { code });
  assert.equal(outro.status, 200);
  assert.equal((await outro.json()).code, code);
});

test("promoção: nome, preço normal e último dia; some depois do fim", () => {
  assert.equal(cafe.coffeePromo({}), null);
  const env = { COFFEE_PROMO: " Black Friday ", COFFEE_PRICE_REGULAR: "USD 3", COFFEE_PROMO_UNTIL: "2026-11-30" };
  assert.deepEqual(cafe.coffeePromo(env, new Date("2026-11-20T12:00:00Z")), { label: "Black Friday", regular: "USD 3", until: "2026-11-30" });
  // O último dia vale até a meia-noite de Brasília (03:00 UTC do dia seguinte)
  assert.ok(cafe.coffeePromo(env, new Date("2026-12-01T02:59:00Z")));
  assert.equal(cafe.coffeePromo(env, new Date("2026-12-01T03:01:00Z")), null);
  // Sem data (ou com data inválida), fica até ser tirada do ambiente
  assert.deepEqual(cafe.coffeePromo({ COFFEE_PROMO: "Black Friday", COFFEE_PROMO_UNTIL: "30/11" }), { label: "Black Friday", regular: null, until: null });
});

test("API: erros viram JSON com código; método e corpo são conferidos", async () => {
  const naoPago = await postar(base, "/api/coffee/redeem", { session: "cs_test_naoexiste1" });
  assert.equal(naoPago.status, 404);
  assert.deepEqual(await naoPago.json(), { error: "unknown_session" });
  assert.equal((await postar(base, "/api/coffee/redeem", "{quebrado")).status, 400);
  assert.equal((await postar(base, "/api/coffee/redeem", JSON.stringify({ session: "x".repeat(5000) }))).status, 413);
  assert.equal((await fetch(`${base}/api/coffee/redeem`)).status, 405);
  assert.equal((await fetch(`${base}/api/nada`)).status, 404);
});

test("API: tentativas demais de código são bloqueadas", async () => {
  const servidorLimite = servidor.createServer({ coffee: servico().cafe });
  await new Promise((r) => servidorLimite.listen(0, "127.0.0.1", r));
  const raiz = `http://127.0.0.1:${servidorLimite.address().port}`;
  try {
    const status = [];
    for (let i = 0; i < 12; i++) status.push((await postar(raiz, "/api/coffee/claim", { code: "CAFE-AAAA-AAAA" })).status);
    assert.deepEqual(status.slice(0, 10), Array(10).fill(404));
    assert.deepEqual(status.slice(10), [429, 429]);
  } finally {
    servidorLimite.close();
  }
});

// ── Configuração no /admin (tabela coffee_settings) ─────────────────────────
const AJUSTES = {
  link: "https://buy.stripe.com/novo_link3",
  linkIds: ["plink_novo12345", "plink_1abcdefgh"],
  price: "USD 3",
  autoPrice: false,
  promo: null,
};

test("ajustes: só link do Stripe, IDs plink_, preço curto e promoção com data válida", () => {
  const { validateSettings } = cafe;
  assert.deepEqual(validateSettings({ ...AJUSTES, linkIds: [" plink_novo12345 ", "plink_novo12345", ""] }).linkIds, ["plink_novo12345"]);
  const ruins = [
    [{ link: "https://evil.example/buy" }, "bad_link"],
    [{ link: "https://buy.stripe.com.evil.example/x1234" }, "bad_link"],
    [{ link: "javascript:alert(1)" }, "bad_link"],
    [{ linkIds: [] }, "bad_link_ids"],
    [{ linkIds: ["cs_test_123456789"] }, "bad_link_ids"],
    [{ linkIds: Array.from({ length: 11 }, (_, i) => `plink_abcdefgh${i}`) }, "bad_link_ids"],
    [{ price: "<b>3</b>" }, "bad_price"],
    [{ price: "" }, "bad_price"],
    [{ promo: { label: "<script>" } }, "bad_promo_label"],
    [{ promo: { label: "Natal", until: "2026-02-30" } }, "bad_promo_until"],
    [{ promo: { label: "Natal", regular: "x".repeat(30) } }, "bad_promo_regular"],
  ];
  for (const [mudanca, codigo] of ruins) assert.throws(() => validateSettings({ ...AJUSTES, ...mudanca }), { status: 400, code: codigo }, codigo);
  assert.deepEqual(validateSettings({ ...AJUSTES, promo: { label: "Natal", regular: "USD 3", until: "2026-12-25" } }).promo, { label: "Natal", regular: "USD 3", until: "2026-12-25" });
  // autoPrice só com true de verdade
  assert.equal(validateSettings({ ...AJUSTES, autoPrice: "true" }).autoPrice, false);
});

test("preço do Stripe: centavos, moedas sem centavos e item sem preço", () => {
  assert.equal(cafe.formatPrice({ unit_amount: 300, currency: "usd" }), "USD 3");
  assert.equal(cafe.formatPrice({ unit_amount: 1590, currency: "brl" }), "BRL 15.90");
  assert.equal(cafe.formatPrice({ unit_amount: 500, currency: "jpy" }), "JPY 500");
  assert.equal(cafe.formatPrice(null), null);
});

// Stripe de mentira com sessões e o item do link (payment_links/…/line_items)
function stripeComPreco(sessoes, precos, links = {}) {
  const chamadas = [];
  const fetch = async (url) => {
    // O link em si (para conferir se o ID é do link salvo); desconhecido = sem permissão
    const link = /payment_links\/([^/?]+)$/.exec(url);
    if (link) {
      const id = decodeURIComponent(link[1]);
      if (links[id] === 404) return { ok: false, status: 404, json: async () => ({}) };
      return links[id] ? { ok: true, status: 200, json: async () => ({ url: links[id] }) } : { ok: false, status: 403, json: async () => ({}) };
    }
    chamadas.push(url);
    const item = /payment_links\/([^/]+)\/line_items/.exec(url);
    if (item) {
      const preco = precos[decodeURIComponent(item[1])];
      if (preco === 403) return { ok: false, status: 403, json: async () => ({}) };
      return preco ? { ok: true, status: 200, json: async () => ({ data: [{ price: preco }] }) } : { ok: false, status: 404, json: async () => ({}) };
    }
    const sessao = sessoes[decodeURIComponent(url.split("/").pop())];
    return sessao ? { ok: true, status: 200, json: async () => sessao } : { ok: false, status: 404, json: async () => ({}) };
  };
  return { fetch, chamadas };
}

test("ajustes salvos substituem o stack.env: link, IDs aceitos, preço e promoção", async () => {
  let agora = PAGO_EM * 1000 + DIA;
  const stripe = stripeComPreco(
    { cs_test_antigo12345: { ...PAGA, payment_link: "plink_1abcdefgh" }, cs_test_outro123456: { ...PAGA, payment_link: "plink_estranho1" } },
    { plink_novo12345: { unit_amount: 500, currency: "usd" } },
  );
  const c = createCoffee({
    stripeKey: "sk_test_x",
    paymentLink: "https://buy.stripe.com/env",
    paymentLinkId: "plink_envenv12",
    price: "USD 3",
    promo: { label: "Antiga", regular: null, until: null },
    settings: cafe.settingsMemory(),
    store: memoryStore(),
    fetch: stripe.fetch,
    now: () => agora,
  });
  // Nada salvo: o stack.env, com a promoção dele
  assert.deepEqual(await c.config(), { enabled: true, link: "https://buy.stripe.com/env", days: 30, devices: 3, price: "USD 3", promo: { label: "Antiga", regular: null, until: null } });
  assert.equal((await c.admin.get()).source, "env");

  const salvo = await c.admin.save({ ...AJUSTES, promo: { label: "Natal", regular: "USD 5", until: "2026-10-05" } });
  assert.equal(salvo.source, "admin");
  assert.deepEqual(await c.config(), {
    enabled: true, link: AJUSTES.link, days: 30, devices: 3, price: "USD 3",
    promo: { label: "Natal", regular: "USD 5", until: "2026-10-05" },
  });
  // Pagamento num link antigo ainda aceito vira código; de outro link, não
  assert.match((await c.redeem("cs_test_antigo12345")).code, /^CAFE-/);
  await assert.rejects(c.redeem("cs_test_outro123456"), { status: 403, code: "other_payment" });

  // Preço lido do Stripe; a promoção some depois do último dia
  await c.admin.save({ ...AJUSTES, autoPrice: true, promo: { label: "Natal", until: "2026-10-05" } });
  agora = Date.parse("2026-10-07T12:00:00Z");
  assert.deepEqual(await c.config(), { enabled: true, link: AJUSTES.link, days: 30, devices: 3, price: "USD 5" });
  assert.equal((await c.admin.get()).stripePrice.value, "USD 5");

  // Voltar ao stack.env
  assert.equal((await c.admin.reset()).source, "env");
  assert.equal((await c.config()).link, "https://buy.stripe.com/env");
});

test("sem permissão no Stripe, o preço digitado continua valendo", async () => {
  const stripe = stripeComPreco({}, { plink_novo12345: 403 });
  const c = createCoffee({ stripeKey: "sk_test_x", paymentLink: "https://buy.stripe.com/env", settings: cafe.settingsMemory({ ...AJUSTES, autoPrice: true }), store: memoryStore(), fetch: stripe.fetch });
  const avisos = [];
  const aviso = console.warn;
  console.warn = (m) => avisos.push(m);
  try {
    assert.equal((await c.config()).price, "USD 3");
    assert.equal((await c.admin.get()).stripePrice.error, "no_permission");
    // Lido uma vez e guardado: não pergunta ao Stripe a cada visita
    await c.config();
    assert.equal(stripe.chamadas.length, 1);
    assert.equal(avisos.length, 1);
  } finally {
    console.warn = aviso;
  }
});

test("API do /admin → Café: senha, só JSON da própria origem, salvar e voltar", async () => {
  const c = createCoffee({ stripeKey: "sk_test_x", paymentLink: "https://buy.stripe.com/env", settings: cafe.settingsMemory(), store: memoryStore(), fetch: stripeComPreco({}, {}).fetch });
  const srv = servidor.createServer({ coffee: c, adminPassword: "segredo-de-teste" });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const raiz = `http://127.0.0.1:${srv.address().port}`;
  const auth = `Basic ${Buffer.from("admin:segredo-de-teste").toString("base64")}`;
  const enviar = (rota, corpo, cabecalhos = {}) =>
    fetch(`${raiz}${rota}`, { method: "POST", headers: { Authorization: auth, "Content-Type": "application/json", ...cabecalhos }, body: JSON.stringify(corpo) });
  const logs = console.log;
  console.log = () => {};
  try {
    assert.equal((await fetch(`${raiz}/api/admin/coffee`)).status, 401);
    const lido = await (await fetch(`${raiz}/api/admin/coffee`, { headers: { Authorization: auth } })).json();
    assert.equal(lido.source, "env");
    assert.equal(lido.settings.link, "https://buy.stripe.com/env");
    // Formulário de outro site (text/plain) ou outra origem: recusado
    assert.equal((await enviar("/api/admin/coffee", AJUSTES, { "Content-Type": "text/plain" })).status, 403);
    assert.equal((await enviar("/api/admin/coffee", AJUSTES, { Origin: "https://evil.example" })).status, 403);
    assert.equal((await enviar("/api/admin/coffee", AJUSTES, { "Sec-Fetch-Site": "cross-site" })).status, 403);
    assert.deepEqual(await (await enviar("/api/admin/coffee", { ...AJUSTES, link: "https://evil.example/x" })).json(), { error: "bad_link" });
    // Salvar vale na hora para a página
    const salvo = await enviar("/api/admin/coffee", AJUSTES, { Origin: raiz, "Sec-Fetch-Site": "same-origin" });
    assert.equal(salvo.status, 200);
    assert.equal((await (await fetch(`${raiz}/api/coffee/config`)).json()).link, AJUSTES.link);
    assert.equal((await enviar("/api/admin/coffee/reset", {})).status, 200);
    assert.equal((await (await fetch(`${raiz}/api/coffee/config`)).json()).link, "https://buy.stripe.com/env");
  } finally {
    console.log = logs;
    srv.close();
  }
});

test("salvar recusa um ID que é de outro link (todo pagamento seria recusado)", async () => {
  const stripe = stripeComPreco({}, {}, { plink_novo12345: "https://buy.stripe.com/outro_link", plink_sumiu1234: 404 });
  const c = createCoffee({ stripeKey: "sk_test_x", paymentLink: "https://buy.stripe.com/env", settings: cafe.settingsMemory(), store: memoryStore(), fetch: stripe.fetch });
  await assert.rejects(c.admin.save(AJUSTES), { status: 400, code: "link_mismatch" });
  await assert.rejects(c.admin.save({ ...AJUSTES, linkIds: ["plink_sumiu1234"] }), { status: 400, code: "link_mismatch" });
  const certo = await c.admin.save({ ...AJUSTES, link: "https://buy.stripe.com/outro_link" });
  assert.equal(certo.linkMatches, true);
});

test("banco fora do ar sem nada lido: café desligado e resgate recusado (nunca cai para o stack.env)", async () => {
  let agora = PAGO_EM * 1000 + DIA;
  let falha = true;
  let leituras = 0;
  const settings = {
    async load() {
      leituras++;
      if (falha) throw new Error("connection refused");
      return null;
    },
    async save() {},
    async clear() {},
  };
  const c = createCoffee({ stripeKey: "sk_test_x", paymentLink: "https://buy.stripe.com/env", settings, store: memoryStore(), fetch: stripeFalso({ cs_test_pago123456: PAGA }).fetch, now: () => agora });
  const erro = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(await c.config(), { enabled: false });
    await assert.rejects(c.redeem("cs_test_pago123456"), { status: 503, code: "settings_unavailable" });
    // Não pergunta ao banco a cada visita durante a queda
    await c.config();
    assert.equal(leituras, 1);
    agora += 11_000;
    falha = false;
    assert.equal((await c.config()).enabled, true);
  } finally {
    console.error = erro;
  }
});

test("/admin: toda gravação precisa vir da própria página (JSON, mesma origem)", async () => {
  const c = createCoffee({ stripeKey: "sk_test_x", paymentLink: "https://buy.stripe.com/env", settings: cafe.settingsMemory(), store: memoryStore(), fetch: stripeComPreco({}, {}).fetch });
  const srv = servidor.createServer({ coffee: c, adminPassword: "segredo-de-teste" });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const raiz = `http://127.0.0.1:${srv.address().port}`;
  const auth = `Basic ${Buffer.from("admin:segredo-de-teste").toString("base64")}`;
  try {
    // Um formulário text/plain de outro site, com a senha em cache no navegador
    const r = await fetch(`${raiz}/api/admin/icons/1/approve`, { method: "POST", headers: { Authorization: auth, "Content-Type": "text/plain" }, body: "{}" });
    assert.equal(r.status, 403);
    assert.deepEqual(await r.json(), { error: "cross_site" });
  } finally {
    srv.close();
  }
});
