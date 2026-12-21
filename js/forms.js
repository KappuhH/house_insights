// Formulieren voor projecten, plattegronden, details, foto's en delen.
import { h, clear, modal, formModal, field, select, toast } from "./dom.js";
import * as api from "./api.js";
import { PHASES, KINDS } from "./constants.js";
import { isPdf, openPdf, renderPdfPage, imageToCanvas, scaleCanvas, cropCanvas, toBlob, readExifDate } from "./files.js";

const FLOOR_ACCEPT = ".pdf,application/pdf,image/png,image/jpeg,image/webp";
const DETAIL_ACCEPT = FLOOR_ACCEPT;

// --- Project ----------------------------------------------------------------

export function projectForm(project, onDone) {
  formModal({
    title: project ? "Project bewerken" : "Nieuw project",
    submitLabel: project ? "Opslaan" : "Project aanmaken",
    fields: [
      field("Naam", h("input", { name: "name", required: true, maxlength: "120", value: project?.name || "", placeholder: "bijv. Den Blieklaan 60" })),
      field("Omschrijving (optioneel)", h("textarea", { name: "description", rows: "3", value: project?.description || "" })),
    ],
    onSubmit: async (fd) => {
      const fields = { name: String(fd.get("name")).trim(), description: String(fd.get("description") || "").trim() };
      if (!fields.name) throw new Error("Vul een naam in.");
      const row = project ? await api.updateProject(project.id, fields) : await api.createProject(fields);
      await onDone?.(row);
    },
  });
}

// --- Bijsnijden -------------------------------------------------------------

function cropper() {
  const box = h("div", { class: "crop-sel", hidden: true });
  const wrap = h("div", { class: "crop-wrap" }, box);
  const reset = h("button", { type: "button", class: "btn small", hidden: true }, "Bijsnijden ongedaan maken");
  const status = h("small", { class: "field-hint" }, "Sleep een kader over de tekening om bij te snijden (optioneel), bijvoorbeeld om een legenda weg te laten.");
  const el = h("div", { class: "cropper", hidden: true }, status, wrap, reset);
  let canvas = null, rect = null, start = null;

  const pt = (e) => {
    const r = canvas.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  const show = (a, b) => {
    const x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]);
    rect = { x, y, w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) };
    Object.assign(box.style, { left: x * 100 + "%", top: y * 100 + "%", width: rect.w * 100 + "%", height: rect.h * 100 + "%" });
    box.hidden = false;
  };
  const clearRect = () => { rect = null; box.hidden = true; reset.hidden = true; };
  reset.addEventListener("click", clearRect);
  wrap.addEventListener("pointerdown", (e) => {
    if (!canvas || e.button !== 0) return;
    e.preventDefault();
    wrap.setPointerCapture(e.pointerId);
    start = pt(e);
    show(start, start);
  });
  wrap.addEventListener("pointermove", (e) => { if (start) show(start, pt(e)); });
  const end = () => {
    if (!start) return;
    start = null;
    if (!rect || rect.w < 0.02 || rect.h < 0.02) clearRect();
    else reset.hidden = false;
  };
  wrap.addEventListener("pointerup", end);
  wrap.addEventListener("pointercancel", end);

  return {
    el,
    rect: () => rect,
    setCanvas(c) {
      canvas?.remove();
      canvas = c;
      c.className = "crop-canvas";
      wrap.prepend(c);
      clearRect();
      el.hidden = false;
    },
    clear() { canvas?.remove(); canvas = null; clearRect(); el.hidden = true; },
  };
}

// --- Plattegrond ------------------------------------------------------------

export function floorForm(bundle, floor, onDone) {
  const isNew = !floor;
  const file = h("input", { type: "file", name: "file", accept: FLOOR_ACCEPT, required: isNew });
  const pageSel = h("select", { name: "page" });
  const pageField = field("Pagina uit de PDF", pageSel);
  pageField.hidden = true;
  const crop = cropper();
  let pdf = null;
  let token = 0;

  const showPage = async () => {
    const my = ++token;
    const c = await renderPdfPage(pdf, Number(pageSel.value), 1400);
    if (my === token) crop.setCanvas(c);
  };
  file.addEventListener("change", async () => {
    const f = file.files[0];
    crop.clear();
    pdf?.destroy?.();
    pdf = null;
    pageField.hidden = true;
    if (!f) return;
    try {
      if (isPdf(f)) {
        pdf = await openPdf(f);
        clear(pageSel).append(...Array.from({ length: pdf.numPages }, (_, i) => h("option", { value: String(i + 1) }, `Pagina ${i + 1}`)));
        pageField.hidden = pdf.numPages < 2;
        await showPage();
      } else {
        crop.setCanvas(await imageToCanvas(f, 1400));
      }
    } catch (err) {
      console.error(err);
      toast("Bestand kon niet worden gelezen: " + err.message, "error");
    }
  });
  pageSel.addEventListener("change", () => showPage().catch((e) => toast(e.message, "error")));

  const m = formModal({
    title: isNew ? "Plattegrond toevoegen" : "Plattegrond bewerken",
    wide: true,
    submitLabel: isNew ? "Toevoegen" : "Opslaan",
    fields: [
      field("Naam", h("input", { name: "name", required: true, maxlength: "80", value: floor?.name || "", placeholder: "bijv. Begane grond" })),
      field(isNew ? "Tekening (PDF, PNG of JPG)" : "Nieuwe tekening (optioneel)", file,
        isNew ? null : "De bolletjes blijven op dezelfde relatieve plek staan. Gebruik een tekening met dezelfde uitsnede."),
      pageField,
      crop.el,
    ],
    onSubmit: async (fd, form, progress) => {
      const name = String(fd.get("name")).trim();
      if (!name) throw new Error("Vul een naam in.");
      const f = file.files[0];
      let image;
      if (f) {
        progress("Tekening verwerken…");
        let canvas = pdf ? await renderPdfPage(pdf, Number(pageSel.value || 1), 3000) : await imageToCanvas(f, 3000);
        canvas = cropCanvas(canvas, crop.rect());
        const jpeg = !pdf && f.type === "image/jpeg";
        image = { blob: await toBlob(canvas, jpeg ? "image/jpeg" : "image/png", 0.9), width: canvas.width, height: canvas.height };
      }
      progress("Uploaden…");
      let row;
      if (isNew) {
        const sort = Math.max(-10, ...bundle.floors.map((x) => x.sort_order)) + 10;
        row = await api.createFloor(bundle.project.id, { name, sort_order: sort }, image);
      } else {
        row = await api.updateFloor(floor, { name }, image);
      }
      pdf?.destroy?.();
      await onDone?.(row);
    },
  });
  m.el.addEventListener("close", () => pdf?.destroy?.());
}

// --- Detail -----------------------------------------------------------------

async function detailFiles(f) {
  if (isPdf(f)) {
    const pdf = await openPdf(f);
    try {
      const canvas = await renderPdfPage(pdf, 1, 2800);
      return {
        image: { blob: await toBlob(canvas, "image/png") },
        pdf: f.type === "application/pdf" ? f : new Blob([f], { type: "application/pdf" }),
      };
    } finally {
      pdf.destroy?.();
    }
  }
  const canvas = await imageToCanvas(f, 2800);
  return { image: { blob: await toBlob(canvas, f.type === "image/jpeg" ? "image/jpeg" : "image/png", 0.9) }, pdf: null };
}

export function detailForm(bundle, detail, onDone) {
  const isNew = !detail;
  const nextNumber = Math.max(0, ...bundle.details.map((d) => d.number)) + 1;
  const removeFile = h("input", { type: "checkbox", name: "remove_file" });
  const hasFile = detail && (detail.image_path || detail.pdf_path);
  formModal({
    title: isNew ? "Nieuw principedetail" : `Detail ${detail.number} bewerken`,
    submitLabel: isNew ? "Toevoegen" : "Opslaan",
    fields: [
      h("div", { class: "grid-2" },
        field("Nummer", h("input", { name: "number", type: "number", min: "1", step: "1", required: true, value: String(detail?.number ?? nextNumber) })),
        field("Titel", h("input", { name: "title", required: true, maxlength: "160", value: detail?.title || "", placeholder: "bijv. Houten vloer op strijkbalk" }))),
      field("Omschrijving", h("textarea", { name: "description", rows: "4", value: detail?.description || "" })),
      field(isNew ? "Tekening (PDF of afbeelding)" : "Nieuwe tekening (optioneel)", h("input", { type: "file", name: "file", accept: DETAIL_ACCEPT }),
        "Bij een PDF wordt de eerste pagina als afbeelding getoond; de PDF zelf blijft te downloaden."),
      hasFile ? h("label", { class: "check" }, removeFile, " Huidige tekening verwijderen") : null,
    ],
    onSubmit: async (fd, form, progress) => {
      const fields = {
        number: Number(fd.get("number")),
        title: String(fd.get("title")).trim(),
        description: String(fd.get("description") || "").trim(),
      };
      if (!Number.isInteger(fields.number) || fields.number < 1) throw new Error("Het nummer moet een geheel getal vanaf 1 zijn.");
      if (!fields.title) throw new Error("Vul een titel in.");
      const f = fd.get("file");
      let files;
      if (f && f.size) {
        progress("Tekening verwerken…");
        files = await detailFiles(f);
      } else if (removeFile.checked) {
        files = { image: null, pdf: null };
      }
      progress("Opslaan…");
      const row = isNew ? await api.createDetail(bundle.project.id, fields, files) : await api.updateDetail(detail, fields, files);
      if (bundle.details.some((d) => d.number === fields.number && d.id !== row.id)) {
        toast(`Let op: nummer ${fields.number} wordt al door een ander detail gebruikt.`, "error");
      }
      await onDone?.(row);
    },
  });
}

// --- Foto's -----------------------------------------------------------------

const detailOptions = (bundle) => [["", "— Geen detail —"],
  ...[...bundle.details].sort((a, b) => a.number - b.number).map((d) => [d.id, `${d.number}. ${d.title}`])];

function localDate(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function photoUploadForm(bundle, preset = {}, onDone) {
  const done = new Set();
  const list = h("ul", { class: "upload-list" });
  const files = h("input", { type: "file", name: "files", accept: "image/*", multiple: true, required: true });
  files.addEventListener("change", () => {
    done.clear();
    clear(list).append(...[...files.files].map((f) => h("li", {}, f.name)));
  });
  formModal({
    title: "Foto's uploaden",
    submitLabel: "Uploaden",
    fields: [
      field("Foto's", files, "Je kunt meerdere foto's tegelijk kiezen. Ze worden verkleind tot max. 2000 px."),
      list,
      h("div", { class: "grid-2" },
        field("Bouwfase", select("phase", PHASES, preset.phase || "algemeen")),
        field("Soort foto", select("kind", KINDS, preset.kind || "overzicht"))),
      field("Detail (optioneel)", select("detail_id", detailOptions(bundle), preset.detail_id || "")),
      field("Bijschrift (optioneel)", h("input", { name: "caption", maxlength: "300" }), "Geldt voor alle gekozen foto's; per foto aan te passen."),
      h("small", { class: "field-hint" }, "De locatie op de plattegrond wijs je daarna per foto aan."),
    ],
    onSubmit: async (fd, form, progress) => {
      const chosen = [...files.files];
      if (!chosen.length) throw new Error("Kies een of meer foto's.");
      const base = {
        phase: fd.get("phase"),
        kind: fd.get("kind"),
        detail_id: fd.get("detail_id") || null,
        caption: String(fd.get("caption") || "").trim(),
      };
      const failed = [];
      for (let i = 0; i < chosen.length; i++) {
        const f = chosen[i];
        if (done.has(i)) continue;
        progress(`Uploaden ${i + 1}/${chosen.length}…`);
        const li = list.children[i];
        try {
          const canvas = await imageToCanvas(f, 2000);
          const image = await toBlob(canvas, "image/jpeg", 0.85);
          const thumb = await toBlob(scaleCanvas(canvas, 480), "image/jpeg", 0.8);
          const taken_at = (await readExifDate(f)) || (f.lastModified ? localDate(f.lastModified) : null);
          await api.createPhoto(bundle.project.id, { ...base, taken_at }, image, thumb);
          done.add(i);
          if (li) li.className = "ok";
        } catch (err) {
          console.error(err);
          failed.push(`${f.name}: ${/decode|source image/i.test(err.message) ? "kan dit bestandstype niet lezen (HEIC? Exporteer als JPG)" : err.message}`);
          if (li) li.className = "fail";
        }
      }
      if (done.size) await onDone?.();
      if (failed.length) throw new Error(`${failed.length} foto('s) mislukt:\n` + failed.join("\n") + "\nKlik nogmaals op Uploaden om alleen de mislukte opnieuw te proberen.");
      toast(`${done.size} foto${done.size === 1 ? "" : "'s"} geüpload`, "ok");
    },
  });
}

export function photoEditForm(bundle, photo, onDone) {
  formModal({
    title: "Foto bewerken",
    fields: [
      field("Bijschrift", h("input", { name: "caption", maxlength: "300", value: photo.caption || "" })),
      h("div", { class: "grid-2" },
        field("Bouwfase", select("phase", PHASES, photo.phase)),
        field("Soort foto", select("kind", KINDS, photo.kind))),
      h("div", { class: "grid-2" },
        field("Detail", select("detail_id", detailOptions(bundle), photo.detail_id || "")),
        field("Datum", h("input", { type: "date", name: "taken_at", value: photo.taken_at || "" }))),
      h("small", { class: "field-hint" }, "De locatie op de plattegrond wijzig je met \"Locatie wijzigen\" bij de foto."),
    ],
    onSubmit: async (fd) => {
      const row = await api.updatePhoto(photo.id, {
        caption: String(fd.get("caption") || "").trim(),
        phase: fd.get("phase"),
        kind: fd.get("kind"),
        detail_id: fd.get("detail_id") || null,
        taken_at: fd.get("taken_at") || null,
      });
      await onDone?.(row);
    },
  });
}

// --- Delen ------------------------------------------------------------------

export function shareDialog(bundle, onDone) {
  const m = modal({ title: "Project delen" });
  const busy = (btn, fn) => async () => {
    btn.disabled = true;
    try { await fn(); } catch (err) { toast(err.message, "error"); } finally { btn.disabled = false; }
  };
  const setToken = async (token) => {
    bundle.project = await api.setShareToken(bundle.project.id, token);
    render();
    onDone?.();
  };
  function render() {
    const token = bundle.project.share_token;
    const body = clear(m.body);
    if (!token) {
      const create = h("button", { class: "btn primary", type: "button" }, "Deellink aanmaken");
      create.addEventListener("click", busy(create, () => setToken(crypto.randomUUID())));
      body.append(
        h("p", {}, "Met een deellink kan iedereen die de link heeft dit project bekijken, zonder account. Wijzigen kan niet; opmerkingen plaatsen op de plattegronden wel (dat kun je uitzetten)."),
        h("div", { class: "form-actions" }, create));
      return;
    }
    const link = api.appUrl() + "#/share/" + token;
    const input = h("input", { readonly: true, value: link, class: "share-input", onfocus: (e) => e.target.select() });
    const copy = h("button", { class: "btn primary", type: "button" }, "Kopiëren");
    copy.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(link); toast("Link gekopieerd", "ok"); } catch { input.select(); document.execCommand?.("copy"); }
    });
    const renew = h("button", { class: "btn", type: "button" }, "Nieuwe link maken");
    renew.addEventListener("click", busy(renew, () => setToken(crypto.randomUUID())));
    const revoke = h("button", { class: "btn danger-outline", type: "button" }, "Link intrekken");
    revoke.addEventListener("click", busy(revoke, () => setToken(null)));
    const allow = h("input", { type: "checkbox", checked: Boolean(bundle.project.share_comments) });
    allow.addEventListener("change", busy(allow, async () => {
      bundle.project = await api.updateProject(bundle.project.id, { share_comments: allow.checked });
      toast(allow.checked ? "Gasten kunnen opmerkingen plaatsen" : "Opmerkingen van gasten staan uit", "ok");
      onDone?.();
    }));
    body.append(
      h("p", {}, "Iedereen met deze link kan het project bekijken (alleen lezen):"),
      h("div", { class: "row-wrap nowrap" }, input, copy),
      h("label", { class: "check share-option" }, allow, " Gasten met de link mogen opmerkingen plaatsen op de plattegronden"),
      h("p", { class: "hint" }, "Met \"Nieuwe link maken\" of \"Link intrekken\" werkt de oude link niet meer. Wie het project al open heeft, ziet de afbeeldingen nog maximaal 6 uur."),
      h("div", { class: "form-actions spread" }, revoke, renew));
  }
  render();
}

// --- Opmerking --------------------------------------------------------------

const GUEST_NAME_KEY = "buildstory-guest-name";

export function commentForm({ guest, floorName, onSubmit }) {
  let saved = "";
  try { saved = localStorage.getItem(GUEST_NAME_KEY) || ""; } catch { /* geen opslag */ }
  formModal({
    title: "Opmerking plaatsen",
    submitLabel: "Plaatsen",
    fields: [
      h("p", { class: "hint" }, `Op ${floorName}, op de plek waar je net klikte.`),
      guest ? field("Je naam", h("input", { name: "author", maxlength: "80", required: true, value: saved, autocomplete: "name", placeholder: "bijv. Jan (aannemer)" })) : null,
      field("Opmerking", h("textarea", { name: "body", rows: "4", maxlength: "2000", required: true, placeholder: "Wat wil je kwijt over deze plek?" })),
      guest ? h("small", { class: "field-hint" }, "Je opmerking is zichtbaar voor iedereen met deze link en voor de eigenaar van het project.") : null,
    ],
    onSubmit: async (fd) => {
      const body = String(fd.get("body") || "").trim();
      const author = guest ? String(fd.get("author") || "").trim() : "Eigenaar";
      if (!body) throw new Error("Schrijf een opmerking.");
      if (guest && !author) throw new Error("Vul je naam in.");
      if (guest) { try { localStorage.setItem(GUEST_NAME_KEY, author); } catch { /* geen opslag */ } }
      await onSubmit({ body, author });
    },
  });
}
