// Builds pages/emoji-icons/lista.json, the full emoji list of the emoji guide
// (copy and paste, with names in English and Portuguese), from pinned packages:
//   - unicode-emoji-json: the emojis in the official Unicode groups and order
//     (the same version the page's Emoji set uses, VERSOES.emoji in iconSets.js);
//   - CLDR annotations (Unicode license): the spoken name ("tts") and the
//     keywords of each emoji in each language. Skin-tone and other derived
//     sequences come from the "derived" package.
// Emojis newer than MAX_VERSION are left out: most phones and computers cannot
// draw them yet, and the page would show empty boxes.
// Run it after a version bump: npm run emojis, then npm run pages.
import { writeFileSync } from "node:fs";

const EMOJI_JSON = "0.9.0";
const CLDR = "49.1.0";
const MAX_VERSION = 15.1;
const LANGS = { en: "en", "pt-BR": "pt" };

// Group names, written by hand (Unicode publishes them only in English)
const GROUPS = {
  "Smileys & Emotion": { en: "Smileys and emotion", "pt-BR": "Carinhas e emoções" },
  "People & Body": { en: "People and body", "pt-BR": "Pessoas e corpo" },
  "Animals & Nature": { en: "Animals and nature", "pt-BR": "Animais e natureza" },
  "Food & Drink": { en: "Food and drink", "pt-BR": "Comida e bebida" },
  "Travel & Places": { en: "Travel and places", "pt-BR": "Viagens e lugares" },
  Activities: { en: "Activities", "pt-BR": "Atividades" },
  Objects: { en: "Objects", "pt-BR": "Objetos" },
  Symbols: { en: "Symbols", "pt-BR": "Símbolos" },
  Flags: { en: "Flags", "pt-BR": "Bandeiras" },
};

async function json(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

const groups = await json(`https://unpkg.com/unicode-emoji-json@${EMOJI_JSON}/data-by-group.json`);
const names = {};
for (const [lang, cldr] of Object.entries(LANGS)) {
  const base = await json(`https://unpkg.com/cldr-annotations-full@${CLDR}/annotations/${cldr}/annotations.json`);
  const derived = await json(
    `https://unpkg.com/cldr-annotations-derived-full@${CLDR}/annotationsDerived/${cldr}/annotations.json`,
  );
  names[lang] = { ...derived.annotationsDerived.annotations, ...base.annotations.annotations };
}

const lookup = (lang, emoji) => names[lang][emoji] ?? names[lang][emoji.replace(/\uFE0F/g, "")];

// Keywords that are not already words of the name, to keep the page light
function keywords(entry, name) {
  const inName = new Set(name.toLowerCase().split(/[\s:,]+/));
  const words = (entry?.default ?? []).map((w) => w.toLowerCase()).filter((w) => w && !inName.has(w));
  return [...new Set(words)].join(" ");
}

const missing = [];
const out = [];
for (const group of groups) {
  const label = GROUPS[group.name];
  if (!label) throw new Error(`group without a translation: ${group.name}`);
  const emojis = [];
  for (const item of group.emojis) {
    if (Number(item.emoji_version) > MAX_VERSION) continue;
    const row = [item.emoji];
    for (const lang of Object.keys(LANGS)) {
      const entry = lookup(lang, item.emoji);
      const name = entry?.tts?.[0];
      if (!name) missing.push(`${lang} ${item.emoji} ${item.name}`);
      row.push(name ?? item.name, keywords(entry, name ?? item.name));
    }
    emojis.push(row);
  }
  out.push({ ...label, emojis });
}
if (missing.length) throw new Error(`emojis without a CLDR name:\n${missing.join("\n")}`);

// One emoji per line, so a version bump shows a readable diff
const body = out
  .map(
    (g) =>
      `  {\n    "en": ${JSON.stringify(g.en)},\n    "pt-BR": ${JSON.stringify(g["pt-BR"])},\n    "emojis": [\n${g.emojis
        .map((e) => `      ${JSON.stringify(e)}`)
        .join(",\n")}\n    ]\n  }`,
  )
  .join(",\n");
const header = `{\n  "fontes": ${JSON.stringify({ "unicode-emoji-json": EMOJI_JSON, cldr: CLDR, ateVersao: MAX_VERSION })},\n  "colunas": ["emoji", "en", "en: palavras", "pt-BR", "pt-BR: palavras"],\n  "grupos": [\n`;
writeFileSync(new URL("../pages/emoji-icons/lista.json", import.meta.url), `${header}${body}\n  ]\n}\n`);
console.log(`lista.json: ${out.reduce((n, g) => n + g.emojis.length, 0)} emojis in ${out.length} groups`);
