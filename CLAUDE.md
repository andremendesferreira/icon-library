# Icon Library

Site at https://iconlibrary.io. Plain ES modules with an MVC layout, no framework and no build step for the front end. See `README.md` for the full description and `CONTRIBUTING.md` for how the code is organized.

## Working rules

- Reply in Portuguese (pt-BR), the maintainer's language. Code comments are in Portuguese, except `scripts/*.js` (English); commit messages in English.
- Commit only when asked. The maintainer runs `git push` and updates the Portainer stack.
- Secrets live only in `stack.env`, which is gitignored. Never paste or print tokens, keys or supporter codes.
- **At the end of every change, update everything it touches before reporting it as done:**
  - `README.md`, in English and Portuguese;
  - the Guide in `pages/guide/*.html`, in all 8 languages, then `npm run pages`;
  - the editor help (`#editor-help` in `public/index.html`) when a command or shortcut changes;
  - `public/llms.txt` when the editor or the `.ile` format changes;
  - `docs/img/*` when the interface in a screenshot changes;
  - this file, when a rule or an architecture note changes.

## Commands

```bash
npm test                      # all tests (node --test, tests/)
PORT=3123 npm start           # local server (no database: coffee, Iconlibrary and reports are off)
npm run pages                 # rebuild public/*.html from pages/
npm run tags                  # rebuild public/json/icons-tags.json after a set version change
npm run generate              # rebuild public/json/icons-categories.json
docker build -t icon-library:teste . && docker run -d -p 3999:3000 icon-library:teste   # then wait for "healthy"
```

## Before calling a change ready

- `npm test` (Node's built-in runner, in `tests/`).
- Interface changes: open the real page in a browser (Chrome DevTools MCP when available), in light and dark themes and at phone width (360 px upward). In editor links, `#svg=`/`#ile=` must be the last parameter; headless Chrome blocks the clipboard, so stub `navigator.clipboard` to read what was copied.
- Server changes: build and run the Docker image and wait for its healthcheck.

## Project agents (`.claude/agents/`)

- `tradutor-8-idiomas`: new i18n keys or page text into the 8 languages.
- `conferente-de-entrega`: read-only checklist at the end of every change.
- `verificador-visual`: light/dark, 360 px, contrast and console in Chrome DevTools.
- `revisor-de-seguranca`: changes touching outside SVG, the DOM, the server, moderation or Stripe.
- `revisor-adsense-seo`: any new page, article, set guide or collection.
- `operador-de-deploy`: Docker healthcheck before a push, production checks after, migration SQL.
- `moderacao-n8n`: the n8n workflows in `docs/` and paste-ready snippets.

## Rules that are easy to miss

- **8 languages:** `en`, `es`, `fr`, `de`, `ru`, `zh-CN`, `pt-BR`, `ja`. Every key in `public/js/i18n/` must exist in all of them (`tests/i18n.test.mjs` enforces it).
- **Generated pages:** `public/{about,guide,privacy,license}*.html` (`PAGINAS`), the set guides (`CONJUNTOS`), the articles (`ARTIGOS`) and the tool pages (`FERRAMENTAS`: `svg-editor`, EN/PT, whose button opens the editor blank through `#svg=`) come from `pages/` through `scripts/build-pages.mjs`. Edit `pages/` and run `npm run pages`; a new page also goes in the sitemap regex in `scripts/server.js` (and its count in `tests/server.test.mjs`). Every generated page gets a breadcrumb (Icon Library › page) on screen and as `BreadcrumbList` JSON-LD; `<!--emojis-->` in the emoji guide becomes the copy-and-paste grid by category (`pages/emoji-icons/categorias.json`, EN/PT names; each emoji a button that `js/views/copiarEmoji.js`, loaded by the grid itself, copies, with a `role="status"` notice); `<!--passos-->` in `pages/guide/` becomes the home's three illustrated steps, copied from `public/index.html` and translated at build time (`tests/paginas.test.mjs`).
- **Browser storage:** every `localStorage` key (`icon-library:*`) is listed in the privacy policy in all 8 languages; a new key goes there too.
- **Plurals in i18n:** each plural form must carry the same `{placeholders}` as the first English form (`tests/i18n.test.mjs`).
- **Set guides and articles are an exception to the 8 languages:** only English and Portuguese for now, the languages the maintainer can review. `data-languages` tells `detect.js` which versions exist. Their text is written by hand: don't generate thin pages from a template, which is what AdSense rejected.
- **Tabler Icons** (`tabler` in `iconSets.js`, @tabler/icons): outline nodes, filled nodes and `icons.json` (categories, lowercased, and tags, some numeric, so `String`) from unpkg; filled items are named `… filled` and use the outline/filled variant filter like Bootstrap. Not `editavel` (that flag only opens Lucide Studio). The server index (`iconIndex.js`) and `check-synonyms.mjs` read Tabler's `icons.json` too.
- **Iconify sets** (Heroicons, Iconoir, Remix Icon): one `icons.json` per set from `@iconify-json/<set>` on unpkg, read by `doIconify` in `iconSets.js`; stroke icons lose their own `stroke-width` so the page's stroke control works. Their categories are in `public/json/icons-categories.json` (`npm run generate`: Heroicons and Iconoir through the Lucide classifier by base name, Remix from the package folders). A new set also needs its entry in `ORIGENS` (author, license, links: the card's ⋯ → *Origin and license* and `tests/busca.test.mjs`), the license page in 8 languages, `footer.credits`, `SETS` in `scripts/searchMisses.js`, `iconIndex.js` and `check-synonyms.mjs`. Logos stay the owners' trademarks: an item may carry `marca` (title, source, guidelines, its own license), which the origin window shows with the brand notice.
- **Animated icons** (Line MD, SVG Spinners; `item.animado`, SMIL inside the SVG): the grid shows the still frame from `congelarAnimacao` (`models/animacao.js`: frozen values, and the peak instead of a zero radius or opacity) and swaps in the animated SVG on hover or focus, never with `prefers-reduced-motion`. Copy, download and code exports keep the animation; the editor, the scratchpad and PNG get the still frame with a toast, because `lerSvg` drops animation tags on purpose. `comIdsUnicos` also renames ids in `begin`/`end` (chained spinners).
- **Icon versions and tags:** the pinned versions in `public/js/models/iconSets.js` must match `scripts/generate-icon-categories.js` and `scripts/generate-icon-tags.js`; after a version change, run `npm run tags` to rebuild `public/json/icons-tags.json` (Feather and Bootstrap keywords). Tag sources are `extra: true`: if they fail, search falls back to names and the categories stay.
- **Search in other languages:** `public/json/sinonimos/<lang>.json` maps local words to English terms (`models/sinonimos.js`, loaded in `app.js` only for that language). Dictionary terms match whole words or exact keywords and rank after direct matches; a partial keyword match ranks last. After editing a dictionary, run `npm run synonyms` (every entry must find an icon). Only pt-BR has a hand-written file; the zero-result searches in /admin show what to add. **The search learns:** the page loads `/api/synonyms/<lang>` (all 8 languages, English included: the file plus `learned_synonyms`, cached 60 s). The daily n8n workflow `docs/n8n-sinonimos.json` reads `/api/moderation/synonyms/pending` (terms searched 3+ times, not tried in 30 days) and posts an LLM's English candidates to `/api/moderation/synonyms/learn`; the server keeps only candidates that find icons in `scripts/iconIndex.js` (Lucide and emoji from unpkg, Feather/Bootstrap from `public/json`, Iconlibrary), with no approval, and drops the term from `search_misses`. `/admin` → Buscas sem resultado → Sinônimos aprendidos edits the terms (`/api/admin/synonyms/edit`, replaces, keeps only those that find icons; *Ensinar sinônimo* on a miss uses it too), asks for a new analysis with a note (`/review`, migration 009: `pending` lists those first with `hint`, and a `learn` that finds icons replaces the terms) or deletes. Learned synonyms are public, which the privacy policy says in 8 languages.
- **Home in other languages (`/?lang=xx`):** `scripts/homeLang.js` serves it already translated (head and the `data-i18n`, `data-i18n-html`, `data-i18n-attr` and `data-i18n-page` body text), because Bing reads the HTML without running JavaScript. A `data-i18n` element with child tags is left for the browser, so keep translated text in tags with no children.
- **Search on text pages:** the header of every generated page has a search form (`./?q=…`, plus `lang` outside English) and `js/views/pageSearch.js` makes `/` focus it; the home applies `?q=` even without `?set=`, searching all sets.
- **Default set:** with no `?set=`, the page opens the last set chosen (`icon-library:set`) or Lucide, without writing `?set=` to the address, so the home stays `/` for search engines.
- **All sets (`TODOS = "all"` in `IconModel`):** typing a search switches to *All sets* by itself (one section per set, `model.grupoDe`), remembering the set it came from (`origem`, first on ties); clearing the search goes back, and the URL stays without `?set=` when it had none. A set picked in the selector with a search typed fixes the search there (`fixado`). `all` is never saved as `icon-library:set` (it downloads every set). A new set in `iconSets.js` joins *All sets* automatically. **Several sets** (`?set=lucide,bootstrap`, `SEPARADOR` in `IconModel`): the selector's checkboxes combine sets (`model.escolha` normalizes to selector order, one key stays single, every key becomes `all`); it works like *All sets* with only those (`fonteDeVarias`, `fontesExibidas`), a search never leaves it, it is saved as `icon-library:set` and its search misses are reported with the combination as the set (`normalizeSet` in `scripts/searchMisses.js`).
- **Searches with no results** (`scripts/searchMisses.js`, table `search_misses`, migration 007): the page reports a zero-result term after 2 s, once per term and set, only with no category filter. Only term, set and language are stored, as a counter; `normalizeTerm` drops anything that looks like personal data. Described in the privacy policy in 8 languages.
- **API list cache:** `scripts/cache.js` keeps the public lists (`/api/iconlibrary/icons`, `/api/reviews`) ready with ETag (304) and gzip for 60 s; any POST to the routes that change a list drops it, before and after the write. A new public list should go through `sendCached` the same way.
- **Dockerfile:** it lists the runtime scripts one by one, so a new file the server loads needs its own `COPY`; generators (`generate-*`, `build-pages.mjs`) stay out of the image.
- **IndexNow:** with `INDEXNOW_KEY` and `SITE_URL`, the server sends every sitemap address to IndexNow a minute after each start (`scripts/indexnow.js`). A new page only needs to be in the sitemap; the next deploy announces it to Bing.
- **Migrations:** applied by hand with the database owner role (`PG_MIGRATE=false`). The app uses another role, so a new table needs its `GRANT`, and the migration must be recorded in `schema_migrations`. At start-up the server compares `migrations/` with `schema_migrations` and checks each feature's tables and privileges (`FEATURE_TABLES` in `scripts/db.js`; add a new table there): anything missing turns the database features off and `/api/health`, the Docker healthcheck, answers 503.

## Scratchpad

The text is the source of truth: the grid above it is rebuilt from `<!-- name -->` + `<svg>…</svg>` blocks (`entradasDoTexto`), and free text stays. Every SVG shown in the grid or added by upload goes through `lerSvg` first (`limparSvg` in `ScratchpadController`). *Save to scratchpad* replaces the block whose SVG was opened (`substituirNoTexto`); if it is gone, the edit is appended.

## Moderation workflows (n8n)

`docs/n8n-*.json` are imported into the maintainer's n8n: ship them without `credentials` (n8n 2.x refuses unknown references) and with `telegramUserId` empty. The Telegram node cannot edit a photo, so the buttons live in a separate text "panel" that each tap edits (`docs/moderacao-n8n.md`).

## Coffee

Everything that leads to the coffee uses the same gold style (`.coffee-button`, `.site-footer__coffee`), in both themes. People who already support the site see the discreet green instead. Other pages link with `#coffee`, and `<!--cafe-->` in `pages/` becomes the button. Don't put a coffee link inside or next to an ad unit: it could be read as part of the ad, and AdSense restricts text around ads. AdSense turned the site down for low-value content on 2026-11-01, so no text may promise ad removal as if ads were already showing. A promotion (`COFFEE_PROMO`, `COFFEE_PRICE_REGULAR`, `COFFEE_PROMO_UNTIL`) adds a black badge to the header button and a strip in the coffee window, ending on its own after the last day; the price charged is always the Payment Link's, and supporters don't see the badge. Pages don't state a price, so a promotion never leaves them out of date.

## Design

`docs/design.md` has the rules: neutral interface, brand blue only for actions and focus, gold only for the coffee. Reading text and controls use 18 px or more (`--fs-texto`) everywhere, dialogs, scratchpad, footer, `kbd`, `code` and the ad label included; the editor (`#editor`, `#editor-help`) uses exactly 16 px (`--fs-editor`), since 18 crowds its footer. Only badge counts may be 16 px elsewhere. To check, walk the visible text nodes and inputs in the browser (dialogs opened) and list computed sizes below the floor. New styles use the tokens in the "Design minimalista" layer at the end of `public/css/icon-library.css`, which comes last and wins. The home starts with the search (sticky at the top, focused with a mouse) and the three illustrated steps; the grid loads in batches of 96 as you scroll. A visitor who has copied an icon (`icon-library:used`, written by `IconController.copiar`) or picked a set gets the compact hero: `js/views/visita.js` in the head adds `html.volta` before paint (smaller title, no subtitle, steps or Guide link, six smaller floating icons, the summary line hidden, one `--respiro` gap between header, title, search and tools); first visits and crawlers always get the full home. The "Arrojado (2026-11)" layer (end of the CSS) adds depth and motion: logo with the name beside it, 38–72 px hero title with the background magnifier and check (`img/lupa-titulo.svg`, `img/check-titulo.svg`, anchor positioning with a fallback), floating icons in the logo colors, numbered steps, tilting cards and frosted sticky bars; `js/views/profundidade.js` only writes CSS variables and classes. Everything animated is `transform`/`opacity` (plus `clip-path` on the check) inside `prefers-reduced-motion: no-preference`.

## Text contrast

Text must reach 4.5:1 (WCAG AA) in both themes. Secondary text uses `var(--il-muted)` and blue text `var(--il-blue-dark)`; both have a dark-theme value, so never hardcode a gray for text. White text on blue sits on `var(--il-action)` / `--il-action-hover`, which stay the same in both themes. `tests/contrast.test.mjs` blocks the old low-contrast colors and checks that `--cor-borda-forte`, the border that identifies a control (the search, form fields), reaches 3:1 in both themes (WCAG 1.4.11).

## Supporter reviews

`docs/avaliacoes.md` has the whole design. Supporters only (valid code), one review per code, everything moderated; an edit of an approved review waits in `pending_json` while the approved one stays live. Shown on the About page through `<!--avaliacoes-->` (the section is generated by `build-pages.mjs` with the `reviews.*` texts as JSON; `js/views/reviews.js` shows it only when the server has it on). Photos: the page converts to JPEG in a canvas, the server accepts only PNG/JPEG and always redraws a 96×96 PNG (`avatarPng`); resvg cannot read WebP. Image size is read from the header and capped (1024 px) before resvg decodes: a tiny file can declare 16000×16000. Logins (`scripts/oauth.js`) only fill name and photo: PKCE, one-time `state`, token dropped, `sha256(provider:id)` kept, ticket returned in the URL fragment; all of it tied to the browser by the `il_review_login` HttpOnly cookie. Moderation decides only the version it saw (`submittedAt`, checked in the same SQL statement). Log pg errors with `logError`, never the raw error: `err.detail` carries the row. No `AggregateRating` in structured data: Google rejects a site's reviews of itself.

## Content-Security-Policy

`scripts/csp.js`: a minimal CSP is enforced on every response; the full allowlist (self, AdSense, Clarity, unpkg) is **report-only** on pages, with violations logged by `/api/csp-report` as `[csp] would block: …`; `/admin` enforces a strict hash-based policy computed from its inline `<script>`/`<style>` at each request. Never add inline JavaScript or `on*` attributes to the pages (`tests/csp.test.mjs` fails); JSON data blocks are fine. A new third-party host (a CDN, a widget) goes in the lists in `csp.js`. To enforce: after a few days of production logs with no unexpected `[csp]` lines, send `PAGES_REPORT_ONLY` as `Content-Security-Policy` instead (keep `report-uri`).

## Microsoft Clarity

`public/js/views/clarity.js` loads in both heads (`public/index.html` and `scripts/build-pages.mjs`), never on localhost or in `/admin`. Any new field or area that shows a supporter code, a form the visitor fills or SVG code needs `data-clarity-mask="true"` (`tests/clarity.test.mjs`). No consent signal is sent, so Clarity runs cookieless in the EEA, UK and Switzerland; the privacy policy says so in all 8 languages.

## Emoji glyph detection

`models/glyphDetector.js` draws every emoji in one grid per batch and reads the canvas once (a read per emoji took ~10 s). It runs in a module Web Worker (`js/workers/glifos.worker.js`, `OffscreenCanvas`; falls back to the page), so the grid never waits: `IconModel.carregar` shows every emoji, `dados.deteccao` resolves later and `IconController.trocarFonte` redraws only if something was hidden. The list of emojis without a design is kept in `icon-library:emoji-glyphs` per user agent and emoji version, so the next visit applies it at once.

## Footer

Links use the same color and SVG icons (`.site-footer__icon`, Bootstrap Icons), in `public/index.html` and `scripts/build-pages.mjs`. The footer has only Privacy and Licenses (plus "Icons" on text pages) and the community links; `.site-footer__quebra` splits the two. Guide, About, Articles and the coffee live in the header.

## Header

The same header on every page: logo plus the name (`.topo__nome`, hidden at 761–1099 px and up to 505 px, where it would wrap the menu; the name stays in `aria-label`), Guide, About, Articles, coffee, language and theme. Text pages get it from `build-pages.mjs` (`NO_TOPO`) as `.topo.topo--fixo` (sticky, frosted glass, `topo--presa` on scroll), with the page search on its own row below. The Articles link points to the English page in languages without one: `enderecoNo()` in `build-pages.mjs`, and `data-i18n-langs="en,pt-BR"` on `data-i18n-page` links (read by `i18n.js`). The Articles page (`pages/articles/`, EN/PT) lists `ARTIGOS` through `<!--artigos-->`, newest first, from each article's own title, date and description: a new article only needs its entry in `ARTIGOS` and the sitemap regex. Each article's JSON comment also carries `date` (YYYY-MM-DD, required: `og:type article`, `article:published_time` and an `Article` JSON-LD after the breadcrumb) and may carry `image`, its own 1200 × 630 share picture; every other page shares `img/og-card.png` (`summary_large_image`).

## SVG editor

- `svgGeometry.js` has pure geometry and `EditorModel.js` holds the state, neither touching the DOM (except `lerSvg`). `EditorView.js` draws and reads input; `EditorController.js` connects them.
- **Selection:** `selecionado` (one shape), `selecionado` + `extras` (several) or `grupoSelecionado` (a whole group). Use `definirSelecao` and `alvos()`; a complete group turns into a group selection.
- **Groups:** `grupos[0]` is the opened icon, with loose shapes. Every other entry is a group, either an icon added on top or `manual: true` from *Group*. A click selects the group; a double click picks one shape. Groups exist only in the editor and in `.ile` files, and the exported SVG stays flat, with no `<g>`.
- **Canvas nodes are recreated on every draw**, so `dblclick` never arrives: the double click is counted in `pointerdown`.
- **Phone layout (up to 900 px wide):** the drawing stays in view, with the tools in tabs below it. `data-painel` blocks use `display: contents` on larger screens, and `data-aba` on `#editor-layout` picks the visible one. A new tool needs its place in a panel, and a keyboard-only action needs a touch path too (`.editor__barra`). Publish and Copy SVG stay in a fixed footer on every tab; the rest of the footer shows only in the Export tab.
- **Touch (`pointer: coarse`, `EditorView.toque`):** larger targets; a touch on a shape only acts when the finger lifts, moves or holds for 500 ms (long press adds or removes it), because selecting on `pointerdown` would clear the selection first. Moving a shape requires it to be selected already. Hints use the `…Touch` keys, and the help shows `.editor-help__toque` rows instead of `.editor-help__teclado`.
- **Esc** goes in order: leave the pen, cancel the split mode, clear the selection, then ask to close the editor.
- **Editor buttons with an icon only** need `title` and `aria-label` through `data-i18n-attr`. `data-i18n` on a button would replace its icon. Combine buttons get their text from `mostrarCombinar`. They use `aria-disabled`, not `disabled`, so a tap on one can explain what is missing, because a phone has no hover.
- **Join** has two modes in `EditorModel.unir`: two selected lines, or one open line (`uniaoDaForma`), which closes it or connects its nearest end to the selected point.
- **Unite / Subtract / Intersect / Exclude** (`EditorModel.prepararCombinacao` / `aplicarCombinacao`): closed shapes only (`formaFechada`, no `transform`); Unite takes 2+, the others exactly 2 (bottom first in drawing order; Subtract removes the top from the bottom). Paper.js 0.12.18 (`public/js/vendor/paper-core.min.js`) runs in a Web Worker (`js/workers/booleanas.worker.js`, started by `controllers/combinarNoWorker.js` on first use) with a 4 s limit: a tangled self-intersecting shape can take minutes, so the worker is terminated instead of freezing the tab (security review). The logic lives once in `models/booleanasNucleo.js`, a plain script the worker loads with `importScripts` and `models/booleanas.js` re-exports for the tests. `aplicarCombinacao` drops the result if the shapes changed during the async call. `paper` is a pinned devDependency; `tests/booleanas.test.mjs` checks the served file is byte-identical to the package. To update it, bump both and rerun the tests.
- **Gradient** (`models/degrade.js`, `aplicarDegrade`): one `<linearGradient>`/`<radialGradient id="il-grad-N">` element per gradient, a direct child of `<svg>` kept as `html`; shapes use `url(#il-grad-N)`. `userSpaceOnUse` from the box of the shapes using it (a straight line has a zero-height bounding box), recomputed in `svg()` by `ajustarDegrades`, so it follows moves. Gradient elements never enter the selection or the layer list (`ehDegrade`) and unused ones are not exported. Iconlibrary accepts them (`svgSafe.js`: only `<stop/>` inside, no `href`/`gradientTransform`, `url(#…)` only to a gradient of the same icon; ids renumbered `il-grad-N`). Ids are page-global, so every SVG put into the page goes through `comIdsUnicos` (`views/html.js`), except the editor canvas, and `semIdsRepetidos` renames ids that collide when an icon is added on top.
- **Fill** (`alternarPreenchimento`) only works on closed shapes (`formaFechada`). Removing the fill of a shape with no stroke gives it a stroke, so it doesn't vanish.
- **SVG from outside** (pasted code, `#svg=`/`#ile=` links, `.ile` files) goes through `lerSvg`, which refuses any `<!DOCTYPE>`/`<!ENTITY>` (entity expansion could freeze the tab), keeps only the elements in `ELEMENTOS_SVG`, drops comments and `<?…?>` and keeps only `href="#…"`. Insert editor SVG into the page with `svgDoTexto` (XML parser), never `innerHTML`: the HTML parser reads comments and `<?…?>` differently, which was an XSS.
- **Zoom** (25%–1600%, `ZOOM_MINIMO`/`ZOOM_MAXIMO`; the percentage button goes back to 100% centered) lives only in the view (`EditorView.zoom`, `centroVista`): the canvas `viewBox` is the icon plus margin divided by the zoom, and `this.escala` (screen pixels per unit) sizes points, handles and the snapping tolerance. Never store zoom in the model or in `.ile`.
- **Selection handles** scale uniformly only: `transformarElemento` assumes similarity transforms (circles, arcs and rounded corners use one scale), so a non-uniform matrix would break them. Handles, X/Y/W/H and the pen all go through the model (`arrastarEscala`, `arrastarGiro`, `definirCaixa`, `adicionarPath`).
- **Snapping** to other shapes happens in `arrastarPonto`/`arrastarElemento` with a tolerance in icon units from the view (Alt passes 0); the targets are computed once per drag (`alvosDeEncaixe`) and the guide lines are `model.guias`.
- **Draft:** `EditorController` keeps the edit in progress in `localStorage` (`icon-library:editor-draft`, listed in the privacy policy) and offers it back when the editor opens; closing the editor deletes it. **Toasts with Undo** (`avisarDesfazivel`) only undo if nothing else changed since.
- **Tab** on the canvas picks the next shape but lets focus leave after the last one (no keyboard trap).
- **Lock** (`bloqueado` on an element, `alternarBloqueado`): `alvos()`, `definirSelecao`, `selecionar`, `selecionarArea`, Tab and `remover` all skip locked shapes, and the canvas draws no hit copy for them, so a click falls through. Only the padlock in the list unlocks. Saved in `.ile` only when true (schema `bloqueado`), never in the SVG.
- **Curved points** (`svgGeometry.js`: `curvarPonto`, `endireitarPonto`, `adicionarPontoCurvo`): a line, polyline or polygon becomes a path first; a closed subpath's `Z` becomes an explicit `L` so its first point can curve too. Straightening turns a segment whose handles lie on the chord back into `L` (tolerance of the 3-decimal rounding).
- **Grid lines** follow the snap step (`passo`: lines every 1, ½ or ¼ unit, thin fractions, none when off).
- **Opening an icon** from a card uses `svgFinal(item, { semCor: true })`: size and stroke from the page, color stays `currentColor`.
- **Reference image** lives only in `EditorView` (`referencia`, a `blob:` URL), like zoom: drawn under the grid lines with `pointer-events: none`, opacity 40–100%, revoked when the editor closes. Never in the model, SVG, `.ile`, draft or server.
- **Show layers** only changes how the canvas and the list are drawn (`EditorView.camadas`). The SVG never gets those colors. A group is one block with one color (`blocosDasCamadas`).
