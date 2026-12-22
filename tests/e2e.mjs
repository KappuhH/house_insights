// Browsertest van de hele app tegen de nagebootste Supabase (tests/mock-supabase.js).
// Gebruik: start een webserver in de repo-map (bijv. `python3 -m http.server 8765`) en voer uit:
//   node tests/e2e.mjs <map-met-testbestanden> [uitvoermap-screenshots]
// De testmap bevat: plattegronden.pdf (≥2 pagina's), pd02.pdf, agepan.pdf, foto1.jpg, foto2.jpg, foto3.jpg
import { createRequire } from "node:module";
import path from "node:path";
import fs from "node:fs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const FIX = path.resolve(process.argv[2] || "tests/fixtures");
const OUT = path.resolve(process.argv[3] || "test-output");
const BASE = process.env.BASE_URL || "http://127.0.0.1:8765/";
fs.mkdirSync(OUT, { recursive: true });

let step = 0;
const errors = [];
const ok = (msg) => console.log(`✓ ${++step}. ${msg}`);
function assert(cond, msg) { if (!cond) throw new Error("ASSERT: " + msg); }

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
await page.addInitScript({ path: path.resolve("tests/mock-supabase.js") });
const shot = (name) => page.screenshot({ path: path.join(OUT, name + ".png") });
const dialog = () => page.locator("dialog[open]").last();
const waitIdle = () => page.waitForTimeout(250);

try {
  await page.goto(BASE);
  await page.getByRole("heading", { name: "Inloggen" }).waitFor();
  await shot("01-login");
  ok("inlogscherm");

  await page.getByRole("button", { name: "Account aanmaken" }).click();
  await page.fill("input[name=email]", "test@example.com");
  await page.fill("input[name=password]", "geheim123");
  await page.locator("form button[type=submit]").click();
  await page.getByRole("heading", { name: "Mijn projecten" }).waitFor();
  ok("account aangemaakt, projectenoverzicht leeg");

  // Uitloggen en weer inloggen (foutmelding bij verkeerd wachtwoord)
  await page.getByRole("button", { name: "Uitloggen" }).click();
  await page.getByRole("heading", { name: "Inloggen" }).waitFor();
  await page.fill("input[name=email]", "test@example.com");
  await page.fill("input[name=password]", "foutfout1");
  await page.locator("form button[type=submit]").click();
  await page.getByText("Onjuist e-mailadres of wachtwoord.").waitFor();
  await page.fill("input[name=password]", "geheim123");
  await page.locator("form button[type=submit]").click();
  await page.getByRole("heading", { name: "Mijn projecten" }).waitFor();
  ok("uit- en inloggen, foutmelding bij verkeerd wachtwoord");

  await page.getByRole("button", { name: "+ Nieuw project" }).first().click();
  await dialog().locator("input[name=name]").fill("Den Blieklaan 60");
  await dialog().locator("textarea[name=description]").fill("Verbouwing woning Soest");
  await dialog().getByRole("button", { name: "Project aanmaken" }).click();
  await page.getByRole("heading", { name: "Den Blieklaan 60" }).waitFor();
  ok("project aangemaakt");

  await page.locator(".switch").click();
  await page.getByRole("button", { name: "+ Plattegrond" }).waitFor();
  ok("beheer aan");

  // Plattegrond uit PDF, pagina 1, bijgesneden
  await page.getByRole("button", { name: "+ Plattegrond" }).click();
  await dialog().locator("input[name=name]").fill("Begane grond");
  await dialog().locator("input[type=file]").setInputFiles(path.join(FIX, "plattegronden.pdf"));
  await dialog().locator(".crop-canvas").waitFor({ timeout: 15000 });
  assert(await dialog().locator("select[name=page] option").count() >= 2, "paginakeuze zichtbaar");
  const c = await dialog().locator(".crop-wrap").boundingBox();
  await page.mouse.move(c.x + c.width * 0.08, c.y + c.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(c.x + c.width * 0.6, c.y + c.height * 0.85, { steps: 8 });
  await page.mouse.up();
  await shot("02-plattegrond-bijsnijden");
  await dialog().getByRole("button", { name: "Toevoegen" }).click();
  await page.locator(".plan img").waitFor();
  await page.waitForFunction(() => document.querySelector(".plan img")?.naturalWidth > 0);
  const dims = await page.evaluate(() => [window.__MOCK_DB__.floors[0].width, window.__MOCK_DB__.floors[0].height]);
  assert(dims[0] > 1000 && dims[0] < 2500, "bijgesneden breedte " + dims);
  ok("plattegrond uit PDF toegevoegd en bijgesneden (" + dims.join("×") + ")");

  await page.getByRole("button", { name: "+ Plattegrond" }).click();
  await dialog().locator("input[name=name]").fill("1e verdieping");
  await dialog().locator("input[type=file]").setInputFiles(path.join(FIX, "plattegronden.pdf"));
  await dialog().locator(".crop-canvas").waitFor({ timeout: 15000 });
  await dialog().locator("select[name=page]").selectOption("2");
  await waitIdle();
  await dialog().getByRole("button", { name: "Toevoegen" }).click();
  await page.getByRole("tab", { name: "1e verdieping" }).waitFor();
  assert(await page.getByRole("tab", { name: "1e verdieping" }).getAttribute("aria-selected") === "true", "nieuwe tab actief");
  ok("tweede plattegrond (pagina 2) toegevoegd");

  // Tabvolgorde wijzigen
  await page.getByRole("button", { name: "←" }).click();
  await waitIdle();
  let tabs = await page.locator(".tabs .tab").allTextContents();
  assert(tabs[0] === "1e verdieping", "volgorde gewisseld: " + tabs);
  await page.getByRole("button", { name: "→" }).click();
  await waitIdle();
  tabs = await page.locator(".tabs .tab").allTextContents();
  assert(tabs[0] === "Begane grond", "volgorde terug: " + tabs);
  ok("volgorde van tabs aanpassen");

  // Schaal instellen (eigenaar, beheer) en meten
  await page.getByRole("tab", { name: "Begane grond" }).click();
  await page.locator(".measure-aside").getByText("Stel eerst een referentieafstand in").waitFor();
  await page.getByRole("button", { name: "Schaal instellen" }).click();
  let ib = await page.locator(".plan img").boundingBox();
  await page.mouse.click(ib.x + ib.width * 0.2, ib.y + ib.height * 0.5);
  await page.mouse.click(ib.x + ib.width * 0.7, ib.y + ib.height * 0.5);
  await dialog().locator("input[name=meters]").fill("5");
  await dialog().getByRole("button", { name: "Schaal opslaan" }).click();
  await page.getByText("5,00 m (referentie)").waitFor();
  const sc = await page.evaluate(() => window.__MOCK_DB__.floors.find((f) => f.name === "Begane grond"));
  assert(sc.scale_m === 5 && Math.abs(sc.scale_x1 - 20) < 0.5 && Math.abs(sc.scale_x2 - 70) < 0.5, "schaal " + JSON.stringify(sc));
  ok("referentieafstand ingesteld (5 m)");

  await page.getByRole("button", { name: "📏 Afstand meten" }).click();
  ib = await page.locator(".plan img").boundingBox();
  await page.mouse.click(ib.x + ib.width * 0.2, ib.y + ib.height * 0.5);
  await page.mouse.click(ib.x + ib.width * 0.7, ib.y + ib.height * 0.5);
  await page.locator(".measure-banner", { hasText: "Totaal: 5,00 m" }).waitFor();
  // 1 m = 10% van de breedte in pixels; 1 m omlaag = 0,1·W/H van de hoogte
  const dy = 0.1 * sc.width / sc.height;
  await page.mouse.click(ib.x + ib.width * 0.7, ib.y + ib.height * (0.5 + dy));
  const total = await page.locator(".measure-total strong").textContent();
  assert(/^Totaal: (5,9\d|6,0\d) m$/.test(total), "totaal na tweede deel: " + total);
  await shot("03a-meten");
  await page.getByRole("button", { name: "Ongedaan maken" }).click();
  await page.locator(".measure-banner", { hasText: "Totaal: 5,00 m" }).waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".measure-banner").waitFor({ state: "hidden" });
  ok("afstand gemeten over twee delen (" + total + "), ongedaan maken en stoppen");

  // Nieuw detail vanuit de plattegrond en plaatsen
  await page.getByRole("tab", { name: "Begane grond" }).click();
  await page.getByRole("button", { name: "+ Nieuw detail en plaatsen" }).click();
  await dialog().locator("input[name=title]").fill("Houten vloer op strijkbalk");
  await dialog().locator("textarea[name=description]").fill("STEICO joist SJ 90 × 240 op strijkbalk 75 × 200.");
  await dialog().locator("input[type=file]").setInputFiles(path.join(FIX, "pd02.pdf"));
  await dialog().getByRole("button", { name: "Toevoegen" }).click();
  await page.locator(".banner").waitFor();
  await shot("03-plaatsen");
  const plan = await page.locator(".plan img").boundingBox();
  await page.mouse.click(plan.x + plan.width * 0.45, plan.y + plan.height * 0.7);
  await page.locator(".marker.detail").waitFor();
  const mk = await page.evaluate(() => window.__MOCK_DB__.detail_markers[0]);
  assert(Math.abs(mk.x - 45) < 1 && Math.abs(mk.y - 70) < 1, "markerpositie " + JSON.stringify(mk));
  ok("detail 1 aangemaakt (PDF) en geplaatst op " + mk.x + "/" + mk.y);

  // Tweede detail via Details-tab, op beide plattegronden
  await page.getByRole("tab", { name: /Details/ }).click();
  await page.getByRole("button", { name: "+ Nieuw detail" }).click();
  assert(await dialog().locator("input[name=number]").inputValue() === "2", "volgnummer 2");
  await dialog().locator("input[name=title]").fill("Gevelopbouw Agepan DWD 16");
  await dialog().locator("input[type=file]").setInputFiles(path.join(FIX, "agepan.pdf"));
  await dialog().getByRole("button", { name: "Toevoegen" }).click();
  await dialog().getByRole("heading", { name: "2. Gevelopbouw Agepan DWD 16" }).waitFor();
  await dialog().locator("select[name=floor]").selectOption({ label: "Begane grond" });
  await page.locator(".banner").waitFor();
  let pb = await page.locator(".plan img").boundingBox();
  await page.mouse.click(pb.x + pb.width * 0.709, pb.y + pb.height * 0.696);
  await page.waitForFunction(() => document.querySelectorAll(".marker.detail").length === 2);
  await page.getByRole("tab", { name: "1e verdieping" }).click();
  await page.locator("select[name=detail]").selectOption({ label: "2. Gevelopbouw Agepan DWD 16" });
  pb = await page.locator(".plan img").boundingBox();
  await page.mouse.click(pb.x + pb.width * 0.709, pb.y + pb.height * 0.696);
  await page.locator(".marker.detail").waitFor();
  assert(await page.evaluate(() => window.__MOCK_DB__.detail_markers.length) === 3, "3 markers");
  ok("detail 2 op twee plattegronden geplaatst");

  // Slepen van een marker
  await page.getByRole("tab", { name: "Begane grond" }).click();
  const m1 = page.locator(".marker.detail", { hasText: "1" });
  const b1 = await m1.boundingBox();
  await page.mouse.move(b1.x + b1.width / 2, b1.y + b1.height / 2);
  await page.mouse.down();
  await page.mouse.move(b1.x + 80, b1.y + 40, { steps: 6 });
  await page.mouse.up();
  await waitIdle();
  const moved = await page.evaluate(() => window.__MOCK_DB__.detail_markers.find((m) => window.__MOCK_DB__.details.find((d) => d.id === m.detail_id).number === 1));
  assert(moved.x > mk.x + 3, "marker versleept " + moved.x);
  ok("marker versleept naar " + moved.x + "/" + moved.y);

  // Detail openen (beheer uit) en bekijken
  await page.locator(".switch").click();
  await page.locator(".marker.detail", { hasText: "1" }).click();
  await dialog().locator(".detail-img img").waitFor();
  await page.waitForFunction(() => document.querySelector("dialog[open] .detail-img img")?.naturalWidth > 0);
  assert(await dialog().getByRole("link", { name: "Open PDF" }).count() === 1, "PDF-link");
  await shot("04-detail");
  await dialog().getByRole("button", { name: "Sluiten" }).click();
  ok("detail-venster met tekening en PDF-link");
  await page.locator(".switch").click();

  // Foto's uploaden
  await page.getByRole("tab", { name: /Foto's/ }).click();
  await page.getByRole("button", { name: "+ Foto's uploaden" }).click();
  await dialog().locator("input[type=file]").setInputFiles(["foto1.jpg", "foto2.jpg", "foto3.jpg"].map((f) => path.join(FIX, f)));
  await dialog().locator("select[name=phase]").selectOption("ruwbouw");
  assert(await dialog().locator("select[name=kind]").count() === 0, "geen soort meer bij uploaden");
  await dialog().locator("select[name=detail_id]").selectOption({ label: "1. Houten vloer op strijkbalk" });
  await dialog().getByRole("button", { name: "Uploaden" }).click();
  await page.waitForFunction(() => document.querySelectorAll(".photo-tile").length === 3, null, { timeout: 15000 });
  const photos = await page.evaluate(() => window.__MOCK_DB__.photos.map((p) => [p.phase, p.taken_at, !!p.thumb_path]));
  assert(photos.every((p) => p[0] === "ruwbouw" && p[2]), "fase/thumb");
  assert(photos.some((p) => p[1] === "2026-03-14") && photos.some((p) => p[1] === "2026-05-02"), "EXIF-datum " + JSON.stringify(photos));
  const sizes = await page.evaluate(async () => { const out = []; for (const [k, b] of window.__MOCK_FILES__) if (k.includes("/photos/")) { const bmp = await createImageBitmap(b); out.push(Math.max(bmp.width, bmp.height)); } return out; });
  assert(sizes.every((s) => s <= 2000) && sizes.includes(480), "verkleind " + sizes);
  ok("3 foto's geüpload met fase, detail, EXIF-datum en verkleining");

  // Foto bewerken: fase en soort
  await page.locator(".photo-tile").first().click();
  await dialog().getByRole("button", { name: "Bewerken" }).click();
  await dialog().locator("input[name=caption]").fill("Oplegging strijkbalk");
  await dialog().locator("select[name=phase]").selectOption("sloopfase");
  await dialog().getByRole("button", { name: "Opslaan" }).click();
  await dialog().getByRole("heading", { name: "Oplegging strijkbalk" }).waitFor();
  ok("foto bewerkt (bijschrift, fase)");

  // Locatie aanwijzen
  await dialog().getByRole("button", { name: "Locatie aanwijzen" }).click();
  await page.locator(".banner").waitFor();
  pb = await page.locator(".plan img").boundingBox();
  await page.mouse.click(pb.x + pb.width * 0.3, pb.y + pb.height * 0.5);
  await page.locator(".marker.photo").waitFor();
  await shot("05-plattegrond-met-foto");
  ok("foto op plattegrond geplaatst");

  // Filters
  await page.getByRole("tab", { name: /Foto's/ }).click();
  await page.locator("select[name=phase]").selectOption("sloopfase");
  assert(await page.locator(".photo-tile").count() === 1, "filter sloopfase");
  await page.locator("select[name=floor]").selectOption("-");
  assert(await page.locator(".photo-tile").count() === 0, "filter zonder locatie + sloop");
  await page.getByRole("button", { name: "Filters wissen" }).click();
  assert(await page.locator("select[name=kind]").count() === 0, "geen soortfilter meer");
  await page.locator("select[name=detail]").selectOption("-");
  assert(await page.locator(".photo-tile").count() === 0, "filter zonder detail");
  await page.getByRole("button", { name: "Filters wissen" }).click();
  await shot("06-fotos");
  ok("filters op fase, detail en locatie");

  // Fotoviewer: vorige/volgende, link naar plattegrond
  await page.locator(".photo-tile").nth(1).click();
  await dialog().locator(".meta", { hasText: "2 / 3" }).waitFor();
  await page.keyboard.press("ArrowRight");
  await dialog().locator(".meta", { hasText: "3 / 3" }).waitFor();
  await shot("07-fotoviewer");
  await dialog().getByRole("button", { name: "Sluiten" }).click();
  ok("fotoviewer met bladeren");

  // Detail toont gekoppelde foto's
  await page.getByRole("tab", { name: /Details/ }).click();
  await page.locator(".card", { hasText: "Houten vloer" }).click();
  assert(await dialog().locator(".photo-tile").count() === 3, "3 foto's bij detail");
  ok("detail toont gekoppelde foto's");

  // Detail bewerken
  await dialog().getByRole("button", { name: "Bewerken" }).click();
  await dialog().locator("input[name=title]").fill("Houten vloer op strijkbalk (rev. A)");
  await dialog().getByRole("button", { name: "Opslaan" }).click();
  await dialog().getByRole("heading", { name: "1. Houten vloer op strijkbalk (rev. A)" }).waitFor();
  await dialog().getByRole("button", { name: "Sluiten" }).click();
  ok("detail bewerkt");

  // Ruimtes tekenen
  await page.getByRole("tab", { name: "Begane grond" }).click();
  await page.getByRole("button", { name: "+ Ruimte tekenen" }).click();
  await page.locator(".draw-banner", { hasText: "Ruimte tekenen" }).waitFor();
  let rb = await page.locator(".plan img").boundingBox();
  const at = (x, y) => [rb.x + rb.width * x, rb.y + rb.height * y];
  for (const [x, y] of [[0.2, 0.4], [0.4, 0.4], [0.4, 0.6], [0.2, 0.6]]) await page.mouse.click(...at(x, y));
  await page.mouse.click(...at(0.2, 0.4)); // eerste punt: sluiten
  await dialog().locator("input[name=name]").fill("Woonkamer");
  await dialog().getByRole("button", { name: "Ruimte opslaan" }).click();
  await page.locator(".room-label", { hasText: "Woonkamer" }).waitFor();
  await page.getByRole("button", { name: "+ Ruimte tekenen" }).click();
  await page.evaluate(() => window.scrollTo(0, 300));
  rb = await page.locator(".plan img").boundingBox();
  for (const [x, y] of [[0.6, 0.6], [0.8, 0.6], [0.8, 0.8]]) await page.mouse.click(...at(x, y));
  await page.mouse.dblclick(...at(0.6, 0.8));
  await dialog().locator("input[name=name]").fill("Keuken");
  await dialog().getByRole("button", { name: "Ruimte opslaan" }).click();
  await page.locator(".room-label", { hasText: "Keuken" }).waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  const roomsDb = await page.evaluate(() => window.__MOCK_DB__.rooms.map((r) => [r.name, r.points.length]));
  assert(JSON.stringify(roomsDb) === '[["Woonkamer",4],["Keuken",4]]', "ruimtes " + JSON.stringify(roomsDb));
  ok("twee ruimtes getekend (sluiten via eerste punt en via dubbelklik)");

  // Lagen
  await page.getByRole("button", { name: "+ Laag" }).click();
  await dialog().locator("input[name=name]").fill("Technische details");
  await dialog().getByRole("checkbox", { name: "1e verdieping" }).check();
  await dialog().getByRole("button", { name: "Toevoegen" }).click();
  await page.locator(".layer-row", { hasText: "Technische details" }).waitFor();
  await page.getByRole("button", { name: "+ Laag" }).click();
  await dialog().locator("input[name=name]").fill("Ideeën");
  await dialog().getByRole("button", { name: "Toevoegen" }).click();
  await page.locator(".layer-row", { hasText: "Ideeën" }).waitFor();
  const layersDb = await page.evaluate(() => window.__MOCK_DB__.layers.map((l) => l.name + "@" + window.__MOCK_DB__.floors.find((f) => f.id === l.floor_id).name).sort());
  assert(JSON.stringify(layersDb) === '["Ideeën@Begane grond","Technische details@1e verdieping","Technische details@Begane grond"]', "lagen " + JSON.stringify(layersDb));
  const colors = await page.evaluate(() => new Set(window.__MOCK_DB__.layers.filter((l) => l.name !== "Technische details" || true).map((l) => l.color)).size);
  assert(colors >= 2, "verschillende kleuren");
  ok("lagen aangemaakt, ook op meerdere plattegronden tegelijk");

  // Detail 2 in laag Technische details (via detailvenster)
  await page.getByRole("tab", { name: /Details/ }).click();
  await page.locator(".card", { hasText: "Agepan" }).click();
  await dialog().locator(".chip", { hasText: "Begane grond · Keuken" }).locator("select").selectOption({ label: "Technische details" });
  await page.waitForFunction(() => window.__MOCK_DB__.detail_markers.some((m) => m.layer_id));
  await dialog().getByRole("button", { name: "Sluiten" }).click();
  ok("bolletje van detail 2 in een laag gezet; ruimte Keuken herkend uit de positie");

  // Nieuwe plaatsing komt in de actieve laag
  await page.getByRole("tab", { name: "Begane grond" }).click();
  await page.locator("select[name=active_layer]").selectOption({ label: "Ideeën" });
  await page.getByRole("button", { name: "+ Nieuw detail en plaatsen" }).click();
  await dialog().locator("input[name=title]").fill("Idee: houten trap");
  await dialog().getByRole("button", { name: "Toevoegen" }).click();
  await page.locator(".banner").waitFor();
  rb = await page.locator(".plan img").boundingBox();
  await page.mouse.click(...at(0.3, 0.45));
  await page.waitForFunction(() => document.querySelectorAll(".marker.detail").length === 3);
  const ideaLayer = await page.evaluate(() => {
    const db = window.__MOCK_DB__; const d = db.details.find((x) => x.title.startsWith("Idee"));
    return db.layers.find((l) => l.id === db.detail_markers.find((m) => m.detail_id === d.id).layer_id)?.name;
  });
  assert(ideaLayer === "Ideeën", "actieve laag " + ideaLayer);
  ok("nieuw geplaatst detail komt in de actieve laag");

  // Lagen aan/uit op de plattegrond
  await page.locator(".layer-row", { hasText: "Technische details" }).locator("input").uncheck();
  await page.waitForFunction(() => document.querySelectorAll(".marker.detail").length === 2);
  await page.locator(".layer-row", { hasText: "Zonder laag" }).locator("input").uncheck();
  await page.waitForFunction(() => document.querySelectorAll(".marker.detail").length === 1 && !document.querySelector(".marker.photo"));
  await shot("06a-lagen-ruimtes");
  await page.getByRole("button", { name: "Alles tonen" }).click();
  await page.waitForFunction(() => document.querySelectorAll(".marker.detail").length === 3);
  ok("lagen verbergen en tonen op de plattegrond");

  // Foto zonder locatie aan een ruimte en laag koppelen
  await page.getByRole("tab", { name: /Foto's/ }).click();
  await page.locator("select[name=floor]").selectOption("-");
  await page.locator(".photo-tile").first().click();
  await dialog().getByRole("button", { name: "Bewerken" }).click();
  await dialog().locator("select[name=room_id]").selectOption({ label: "Keuken" });
  await dialog().locator("select[name=layer_id]").selectOption({ label: "Ideeën" });
  await dialog().getByRole("button", { name: "Opslaan" }).click();
  await dialog().locator("dd", { hasText: "Keuken" }).waitFor();
  await dialog().getByRole("button", { name: "Sluiten" }).click();
  const linked = await page.evaluate(() => window.__MOCK_DB__.photos.filter((p) => p.room_id && p.layer_id && p.floor_id && p.x == null).length);
  assert(linked === 1, "foto gekoppeld zonder locatie");
  // Ongeldige combinatie: laag op een andere plattegrond dan de ruimte
  await page.getByRole("button", { name: "Filters wissen" }).click();
  await page.locator("select[name=room]").selectOption({ label: "Keuken" });
  assert(await page.locator(".photo-tile").count() === 1, "filter ruimte Keuken");
  await page.locator(".photo-tile").first().click();
  await dialog().getByRole("button", { name: "Bewerken" }).click();
  const tdOneUp = await page.evaluate(() => window.__MOCK_DB__.layers.find((l) => l.name === "Technische details" && window.__MOCK_DB__.floors.find((f) => f.id === l.floor_id).name === "1e verdieping").id);
  await dialog().locator("select[name=layer_id]").selectOption(tdOneUp);
  await dialog().getByRole("button", { name: "Opslaan" }).click();
  await dialog().locator(".form-error", { hasText: "dezelfde plattegrond" }).waitFor();
  await dialog().getByRole("button", { name: "Annuleren" }).click();
  ok("foto zonder locatie gekoppeld aan ruimte en laag; foute combinatie geweigerd");

  // Filters in Foto's en Details
  await page.locator("select[name=room]").selectOption({ label: "Woonkamer" });
  assert(await page.locator(".photo-tile").count() === 1, "foto met locatie in Woonkamer");
  await page.locator("select[name=room]").selectOption("-");
  assert(await page.locator(".photo-tile").count() === 1, "zonder ruimte: 1");
  await page.getByRole("button", { name: "Filters wissen" }).click();
  await page.locator("select[name=layer]").selectOption({ label: "Ideeën" });
  assert(await page.locator(".photo-tile").count() === 1, "laag Ideeën: 1 foto");
  await page.getByRole("button", { name: "Filters wissen" }).click();
  await page.getByRole("tab", { name: /Details/ }).click();
  await page.getByRole("heading", { name: "Principedetails" }).waitFor();
  await page.locator("select[name=room]").selectOption({ label: "Keuken" });
  assert(await page.locator(".card").count() === 1, "detail in Keuken");
  await page.locator("select[name=room]").selectOption("");
  await page.locator("select[name=layer]").selectOption({ label: "Technische details" });
  assert(await page.locator(".card").count() === 1, "laag technische details");
  await page.locator("select[name=layer]").selectOption({ label: "Ideeën" });
  await page.locator(".card", { hasText: "Idee: houten trap" }).waitFor();
  await page.getByRole("button", { name: "Filters wissen" }).click();
  assert(await page.locator(".card").count() === 3, "alle details");
  ok("filteren op ruimte en laag in Foto's en Details");

  // Ruimtevenster
  await page.getByRole("tab", { name: "Begane grond" }).click();
  await page.locator(".rooms-aside .list-item", { hasText: "Keuken" }).click();
  await dialog().getByRole("heading", { name: "Keuken" }).waitFor();
  assert(await dialog().locator(".list-item").count() === 1 && await dialog().locator(".photo-tile").count() === 1, "ruimtevenster");
  await dialog().getByRole("button", { name: "Hernoemen" }).click();
  await dialog().locator("input[name=name]").fill("Keuken en bijkeuken");
  await dialog().getByRole("button", { name: "Opslaan" }).click();
  await dialog().getByRole("heading", { name: "Keuken en bijkeuken" }).waitFor();
  await dialog().getByRole("button", { name: "Sluiten" }).click();
  ok("ruimtevenster met details en foto's; ruimte hernoemd");

  // Meerdere foto's tegelijk aan een laag toewijzen
  const layerId = (name, floor) => page.evaluate(([n, f]) => {
    const db = window.__MOCK_DB__;
    return db.layers.find((l) => l.name === n && db.floors.find((x) => x.id === l.floor_id).name === f).id;
  }, [name, floor]);
  const photoLayers = () => page.evaluate(() => window.__MOCK_DB__.photos.map((p) => window.__MOCK_DB__.layers.find((l) => l.id === p.layer_id)?.name || "-").sort().join(","));
  await page.getByRole("tab", { name: /Foto's/ }).click();
  await page.getByRole("button", { name: "Selecteren", exact: true }).click();
  await page.locator(".selection-bar").getByRole("button", { name: "Alles (3)" }).click();
  await page.locator(".selection-bar", { hasText: "3 geselecteerd" }).waitFor();
  await page.locator("select[name=bulk_layer]").selectOption(await layerId("Ideeën", "Begane grond"));
  await page.locator(".selection-bar").getByRole("button", { name: "Toewijzen" }).click();
  await page.getByText("3 foto's in laag \"Ideeën\" gezet").waitFor();
  assert(await photoLayers() === "Ideeën,Ideeën,Ideeën", "alle in Ideeën: " + await photoLayers());
  assert(await page.locator(".photo-tile .layer-tag", { hasText: "Ideeën" }).count() === 3, "laaglabel op tegels");
  await shot("06b-selecteren");
  // Laag op een andere plattegrond: foto's op de begane grond worden overgeslagen
  await page.locator(".photo-tile").first().click();
  await page.locator("select[name=bulk_layer]").selectOption(await layerId("Technische details", "1e verdieping"));
  await page.locator(".selection-bar").getByRole("button", { name: "Toewijzen" }).click();
  await page.getByText("overgeslagen omdat de laag op een andere plattegrond ligt").waitFor();
  await page.getByRole("button", { name: "Selecteren stoppen" }).click();
  ok("foto's in bulk aan een laag toegewezen; foto's op een andere plattegrond overgeslagen");

  // Laag van één foto wijzigen in de fotoviewer
  await page.locator("select[name=layer]").selectOption({ label: "Ideeën" });
  const n0 = await page.locator(".photo-tile").count();
  await page.locator(".photo-tile").first().click();
  await dialog().locator("select[name=photo_layer]").selectOption(await layerId("Technische details", "Begane grond"));
  await page.waitForFunction(() => window.__MOCK_DB__.photos.some((p) => window.__MOCK_DB__.layers.find((l) => l.id === p.layer_id)?.name === "Technische details"));
  await dialog().getByRole("button", { name: "Sluiten" }).click();
  await page.waitForFunction((n) => document.querySelectorAll(".photo-tile").length === n - 1, n0);
  await page.getByRole("button", { name: "Filters wissen" }).click();
  ok("laag van een foto gewijzigd in de fotoviewer");

  // Tijdlijn: foto's aan- en uitzetten
  const onTl = () => page.evaluate(() => window.__MOCK_DB__.photos.filter((p) => p.on_timeline).length);
  await page.locator(".photo-tile").first().click();
  await dialog().locator("input[name=on_timeline]").check();
  await page.waitForFunction(() => window.__MOCK_DB__.photos.filter((p) => p.on_timeline).length === 1);
  await dialog().getByRole("button", { name: "Sluiten" }).click();
  await page.locator(".photo-tile .tl-badge").first().waitFor();
  await page.getByRole("button", { name: "Selecteren", exact: true }).click();
  await page.locator(".selection-bar").getByRole("button", { name: "Alles (3)" }).click();
  await page.locator(".selection-bar").getByRole("button", { name: "Op tijdlijn" }).click();
  await page.getByText("3 foto's op de tijdlijn gezet").waitFor();
  assert(await onTl() === 3, "3 op tijdlijn");
  await page.locator(".photo-tile").nth(2).click();
  await page.locator(".selection-bar").getByRole("button", { name: "Van tijdlijn" }).click();
  await page.getByText("1 foto van de tijdlijn gehaald").waitFor();
  assert(await onTl() === 2, "2 op tijdlijn");
  await page.getByRole("button", { name: "Selecteren stoppen" }).click();
  await page.locator("select[name=timeline]").selectOption("nee");
  assert(await page.locator(".photo-tile").count() === 1, "filter niet op tijdlijn");
  await page.getByRole("button", { name: "Filters wissen" }).click();
  ok("foto's op de tijdlijn gezet (los en in bulk) en eraf gehaald; filter op tijdlijn");

  // Tab Tijdlijn en tijdlijnlink
  await page.getByRole("tab", { name: /Tijdlijn/ }).click();
  await page.getByRole("heading", { name: "Tijdlijn", exact: true }).waitFor();
  assert(await page.locator(".tl-photo").count() === 2, "2 foto's op tijdlijn-tab");
  const days = await page.locator(".tl-day time").evaluateAll((els) => els.map((e) => e.getAttribute("datetime")));
  assert(days.length >= 1 && [...days].sort().reverse().join() === days.join(), "nieuwste eerst: " + days);
  await page.getByRole("button", { name: "Tijdlijn delen" }).click();
  await dialog().getByRole("button", { name: "Tijdlijnlink aanmaken" }).click();
  const timelineLink = await dialog().locator(".share-input").inputValue();
  assert(timelineLink.includes("#/tijdlijn/"), "tijdlijnlink " + timelineLink);
  await dialog().getByRole("button", { name: "Sluiten" }).click();
  await page.getByRole("button", { name: "Tijdlijn gedeeld ✓" }).waitFor();
  await shot("06c-tijdlijn-tab");
  ok("tijdlijn-tab toont de tijdlijnfoto's; tijdlijnlink aangemaakt");

  // Delen
  await page.getByRole("button", { name: "Delen" }).click();
  await dialog().getByRole("button", { name: "Deellink aanmaken" }).click();
  const link = await dialog().locator(".share-input").inputValue();
  assert(link.includes("#/share/"), "deellink " + link);
  await dialog().getByRole("button", { name: "Sluiten" }).click();
  ok("deellink aangemaakt");

  await page.getByRole("button", { name: "Uitloggen" }).click();
  await page.getByRole("heading", { name: "Inloggen" }).waitFor();
  await page.goto(link);
  await page.getByRole("heading", { name: "Den Blieklaan 60" }).waitFor();
  assert(await page.locator(".switch").count() === 0, "geen beheer in deellink");
  assert(await page.getByRole("button", { name: "Uitloggen" }).count() === 0, "niet ingelogd");
  await page.locator(".marker.detail").first().waitFor();
  await page.waitForFunction(() => document.querySelector(".plan img")?.naturalWidth > 0);
  await shot("08-deellink");
  await page.locator(".marker.detail", { hasText: "2" }).click();
  assert(await dialog().getByRole("button", { name: "Bewerken" }).count() === 0, "geen bewerken in deellink");
  await dialog().getByRole("button", { name: "Sluiten" }).click();
  await page.getByRole("tab", { name: /Foto's/ }).click();
  assert(await page.getByRole("button", { name: "+ Foto's uploaden" }).count() === 0, "geen upload in deellink");
  ok("deellink werkt alleen-lezen zonder in te loggen");

  // Openbare tijdlijnpagina (niet ingelogd)
  await page.goto(timelineLink);
  await page.locator(".tl-hero h1", { hasText: "Den Blieklaan 60" }).waitFor();
  await page.locator(".tl-hero .eyebrow", { hasText: "Volg de bouw" }).waitFor();
  await page.waitForFunction(() => document.querySelectorAll(".tl-photo img").length === 2 && [...document.querySelectorAll(".tl-photo img")].every((i) => i.naturalWidth > 0));
  assert(await page.locator(".plan, .tabs, .marker").count() === 0, "geen plattegronden of tabs op tijdlijn");
  assert(await page.getByRole("button", { name: "Bewerken" }).count() === 0, "niets te bewerken op tijdlijn");
  await shot("08a-tijdlijn-openbaar");
  await page.locator(".tl-photo").first().click();
  await dialog().locator(".photo-view img").waitFor();
  await dialog().getByRole("button", { name: "Volgende" }).click();
  await dialog().locator(".meta", { hasText: "2 / 2" }).waitFor();
  await dialog().getByRole("button", { name: "Sluiten" }).click();
  ok("openbare tijdlijn: alleen de tijdlijnfoto's, zonder plattegronden, met fotoviewer");
  await page.goto(timelineLink.replace(/[0-9a-f]{12}$/, "000000000000"));
  await page.getByText("Deze tijdlijn bestaat niet").waitFor();
  ok("onbekende tijdlijnlink geeft een nette melding");
  await page.goto(link);
  await page.getByRole("heading", { name: "Den Blieklaan 60" }).waitFor();

  // Gast ziet ruimtes en lagen en kan filteren
  await page.getByRole("tab", { name: "Begane grond" }).click();
  await page.locator(".room-label").first().waitFor({ timeout: 5000 }).catch(() => {});
  assert(await page.locator(".room-label").count() === 2, "gast ziet ruimtes: " + await page.locator(".room-label").count() + " " + await page.locator(".side").innerText());
  assert(await page.getByRole("button", { name: "+ Ruimte tekenen" }).count() === 0 && await page.getByRole("button", { name: "+ Laag" }).count() === 0, "gast kan niet tekenen");
  await page.locator(".layer-row", { hasText: "Ideeën" }).locator("input").uncheck();
  await page.waitForFunction(() => document.querySelectorAll(".marker.detail").length === 2);
  await page.locator(".layer-row", { hasText: "Ideeën" }).locator("input").check();
  await page.locator(".room-label", { hasText: "Woonkamer" }).click();
  assert(await dialog().locator(".photo-tile").count() === 1, "gast ziet foto in ruimte");
  assert(await dialog().getByRole("button", { name: "Hernoemen" }).count() === 0, "gast kan niet hernoemen");
  await dialog().getByRole("button", { name: "Sluiten" }).click();
  ok("gast ziet ruimtes en lagen en kan lagen aan/uit zetten");

  // Gast kan meten (schaal is ingesteld), maar ziet geen schaalknoppen
  assert(await page.getByRole("button", { name: "Schaal instellen" }).count() === 0, "gast kan geen schaal instellen");
  await page.getByRole("button", { name: "📏 Afstand meten" }).click();
  pb = await page.locator(".plan img").boundingBox();
  await page.mouse.click(pb.x + pb.width * 0.2, pb.y + pb.height * 0.3);
  await page.mouse.click(pb.x + pb.width * 0.45, pb.y + pb.height * 0.3);
  await page.locator(".measure-banner", { hasText: "Totaal: 2,50 m" }).waitFor();
  await page.getByRole("button", { name: "Klaar" }).click();
  ok("gast meet afstand via de deellink (2,50 m)");

  // Gast plaatst een opmerking op de plattegrond
  await page.locator(".side").getByRole("button", { name: "Opmerking plaatsen" }).click();
  await page.locator(".banner").waitFor();
  pb = await page.locator(".plan img").boundingBox();
  await page.mouse.click(pb.x + pb.width * 0.62, pb.y + pb.height * 0.4);
  await dialog().locator("input[name=author]").fill("Jan (aannemer)");
  await dialog().locator("textarea[name=body]").fill("Hier zit een leiding in de vloer, graag even overleggen.");
  await dialog().getByRole("button", { name: "Plaatsen" }).click();
  await page.locator(".marker.comment").waitFor();
  const gc = await page.evaluate(() => window.__MOCK_DB__.comments[0]);
  assert(gc && gc.is_guest && gc.author_name === "Jan (aannemer)" && Math.abs(gc.x - 62) < 1, "gastopmerking " + JSON.stringify(gc));
  assert((await page.getByRole("tab", { name: /Opmerkingen/ }).textContent()).includes("(1)"), "tab telt 1");
  await shot("08a-gast-opmerking");
  await page.locator(".marker.comment").click();
  assert(await dialog().getByRole("button", { name: /Afhandelen/ }).count() === 0, "gast kan niet afhandelen");
  await dialog().getByRole("button", { name: "Sluiten" }).click();
  ok("gast plaatst opmerking op de plattegrond (zonder beheerrechten)");

  // Terugval als de functie faalt: gegevens zichtbaar, met melding
  await page.evaluate(() => { window.__MOCK_FUNCTION_FAILS__ = true; });
  await page.goto(BASE + "#/");
  await page.goto(link);
  await page.getByText("De tekeningen en foto's kunnen nu niet worden geladen.").waitFor();
  assert(await page.locator(".marker.detail").count() >= 1, "bolletjes ook zonder afbeeldingen");
  await shot("08b-deellink-terugval");
  await page.evaluate(() => { window.__MOCK_FUNCTION_FAILS__ = false; });
  ok("deellink valt terug op gegevens zonder afbeeldingen als de functie faalt");

  // Terug als eigenaar; link intrekken
  await page.goto(BASE + "#/");
  await page.fill("input[name=email]", "test@example.com");
  await page.fill("input[name=password]", "geheim123");
  await page.locator("form button[type=submit]").click();
  await page.locator(".card.project", { hasText: "1 open opmerking" }).waitFor();
  await page.locator(".card.project").click();

  // Eigenaar beheert opmerkingen
  await page.getByRole("tab", { name: "Opmerkingen (1)" }).click();
  await page.locator(".comment-card", { hasText: "leiding in de vloer" }).click();
  await dialog().getByText("Jan (aannemer) (gast)").waitFor();
  await dialog().getByRole("button", { name: "Afhandelen ✓" }).click();
  await page.getByRole("tab", { name: "Opmerkingen (0)" }).waitFor();
  assert(await page.locator(".comment-card").count() === 0, "open lijst leeg");
  await page.locator("select[name=status]").selectOption("resolved");
  await page.locator(".comment-card.resolved").click();
  await dialog().getByRole("button", { name: "Heropenen" }).click();
  await page.getByRole("tab", { name: "Opmerkingen (1)" }).waitFor();
  ok("eigenaar handelt opmerking af en heropent hem");

  await page.getByRole("tab", { name: "Begane grond" }).click();
  await page.locator(".marker.comment").click();
  await dialog().getByRole("button", { name: "Verwijderen" }).click();
  await dialog().getByRole("button", { name: "Verwijderen" }).click();
  await page.getByRole("tab", { name: "Opmerkingen (0)" }).waitFor();
  assert(await page.evaluate(() => window.__MOCK_DB__.comments.length) === 0, "opmerking weg");
  ok("eigenaar verwijdert opmerking");

  await page.getByRole("button", { name: "Gedeeld ✓" }).click();
  await dialog().locator(".share-option input").uncheck();
  await page.waitForFunction(() => window.__MOCK_DB__.projects[0].share_comments === false);
  ok("eigenaar zet opmerkingen van gasten uit");
  await dialog().getByRole("button", { name: "Link intrekken" }).click();
  await dialog().getByRole("button", { name: "Deellink aanmaken" }).waitFor();
  await dialog().getByRole("button", { name: "Sluiten" }).click();
  await page.goto(link);
  await page.getByText("Link niet gevonden of ingetrokken").waitFor();
  ok("ingetrokken deellink werkt niet meer");

  // Beheer: verwijderen
  await page.goto(BASE + "#/");
  await page.locator(".card.project").click();
  await page.locator(".switch").click();
  await page.getByRole("tab", { name: /Foto's/ }).click();
  await page.locator(".photo-tile").first().click();
  await dialog().getByRole("button", { name: "Verwijderen" }).click();
  await dialog().getByRole("button", { name: "Verwijderen" }).click();
  await page.waitForFunction(() => document.querySelectorAll(".photo-tile").length === 2);
  ok("foto verwijderd");

  await page.getByRole("tab", { name: /Details/ }).click();
  await page.locator(".card", { hasText: "Gevelopbouw" }).click();
  await dialog().getByRole("button", { name: "Verwijderen" }).click();
  await dialog().getByRole("button", { name: "Verwijderen" }).click();
  await page.waitForFunction(() => document.querySelectorAll(".card").length === 2);
  assert(await page.evaluate(() => window.__MOCK_DB__.detail_markers.length) === 2, "markers van detail 2 weg");
  ok("detail verwijderd, inclusief bolletjes");

  await page.getByRole("tab", { name: "1e verdieping" }).click();
  await page.locator(".side").getByRole("button", { name: "Verwijderen", exact: true }).click();
  await dialog().getByRole("button", { name: "Verwijderen" }).click();
  await page.getByRole("tab", { name: "1e verdieping" }).waitFor({ state: "detached" });
  ok("plattegrond verwijderd");

  const filesBefore = await page.evaluate(() => window.__MOCK_FILES__.size);
  await page.getByRole("button", { name: "Project verwijderen" }).click();
  await dialog().getByRole("button", { name: "Project verwijderen" }).click();
  await page.getByRole("heading", { name: "Nog geen projecten" }).waitFor();
  const filesAfter = await page.evaluate(() => window.__MOCK_FILES__.size);
  assert(filesAfter === 0, `bestanden opgeruimd (${filesBefore} → ${filesAfter})`);
  ok(`project verwijderd, alle ${filesBefore} bestanden opgeruimd`);

  // Mobiel
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("09-mobiel");
} catch (err) {
  await shot("FOUT").catch(() => {});
  console.error("✗", err.message);
  errors.push(err.message);
}
await browser.close();
const real = errors.filter((e) => !/favicon|Link niet gevonden of ingetrokken|status of 500|Deellink-functie mislukt|dezelfde plattegrond|tijdlijn bestaat niet|status of 404/.test(e)); // laatste is verwacht (ingetrokken link)
if (real.length) { console.error("\nFouten:\n" + real.join("\n")); process.exit(1); }
console.log("\nAlle stappen geslaagd.");
