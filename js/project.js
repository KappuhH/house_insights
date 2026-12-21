// Projectweergave: plattegronden met bolletjes, details en foto's. Ook gebruikt voor de alleen-lezen deellink.
import { h, clear, modal, confirmModal, toast, select, formatDate } from "./dom.js";
import * as api from "./api.js";
import * as forms from "./forms.js";
import * as measure from "./measure.js";
import { PHASES, KINDS, label } from "./constants.js";

const ui = {
  beheer: false,
  placing: null,      // { kind: "detail"|"photo", id, label }
  highlight: null,    // id van een foto/detail om op te laten lichten
  showPhotos: true,
  showComments: true,
  showResolved: false,
  commentFilter: "open", // open | resolved | all
  filter: { phase: "", kind: "", detail: "", floor: "" },
  projectId: null,
};

let ctx; // { root, bundle, readonly, tab, base, reload, go }

// Lege plattegrond (4:3) als de afbeelding niet beschikbaar is, zodat bolletjes toch zichtbaar blijven.
const PLACEHOLDER = "data:image/svg+xml," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200"><rect width="100%" height="100%" fill="#ece9e1"/></svg>');

export function renderProject(c) {
  if (ui.projectId !== c.bundle.project.id) {
    ui.projectId = c.bundle.project.id;
    ui.placing = null;
    ui.highlight = null;
    ui.filter = { phase: "", kind: "", detail: "", floor: "" };
  }
  if (c.readonly) ui.beheer = false;
  ctx = c;
  draw();
}

// --- Hulpfuncties -----------------------------------------------------------

const isEdit = () => !ctx.readonly && ui.beheer;
const url = (path) => (path ? ctx.bundle.urls[path] : null);
const floorsSorted = () => [...ctx.bundle.floors].sort((a, b) =>
  a.sort_order - b.sort_order || String(a.created_at).localeCompare(String(b.created_at)));
const detailsSorted = () => [...ctx.bundle.details].sort((a, b) => a.number - b.number || a.title.localeCompare(b.title));
const floorById = (id) => ctx.bundle.floors.find((f) => f.id === id);
const detailById = (id) => ctx.bundle.details.find((d) => d.id === id);
const markersOf = (pred) => ctx.bundle.markers.filter(pred);
const comments = () => ctx.bundle.comments || [];
const openComments = () => comments().filter((c) => !c.resolved_at);
const canComment = () => !ctx.readonly || Boolean(ctx.bundle.project.share_comments);
const commentsSorted = (list = comments()) => [...list].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
const photosSorted = (list = ctx.bundle.photos) => [...list].sort((a, b) =>
  String(b.taken_at || b.created_at).localeCompare(String(a.taken_at || a.created_at)));

function go(tab) {
  ctx.go(tab);
}

function closeModals() {
  document.querySelectorAll("dialog[open]").forEach((d) => d.close());
}

async function run(fn, okMessage) {
  try {
    await fn();
    if (okMessage) toast(okMessage, "ok");
  } catch (err) {
    console.error(err);
    toast(err.message || String(err), "error");
  }
}

function numBadge(n, extra = "") {
  return h("span", { class: "num " + extra }, String(n));
}

function svgIcon(d) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(ns, "path");
  p.setAttribute("d", d);
  p.setAttribute("fill", "currentColor");
  svg.append(p);
  return svg;
}
const bubbleSvg = () => svgIcon("M4 3h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-8.6L6 22v-4H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm3 5.5v2h10v-2H7Zm0 4v2h7v-2H7Z");
const checkSvg = () => svgIcon("M9.5 16.2 5.3 12l-1.4 1.4 5.6 5.6L20.1 8.4 18.7 7z");

const cameraSvg = () => {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(ns, "path");
  p.setAttribute("d", "M9 4 7.5 6H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-3.5L15 4H9Zm3 4.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9Zm0 2a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z");
  p.setAttribute("fill", "currentColor");
  svg.append(p);
  return svg;
};

// --- Opbouw -----------------------------------------------------------------

function draw() {
  const floors = floorsSorted();
  let tab = ctx.tab;
  if (!tab || (!["details", "fotos", "opmerkingen"].includes(tab) && !floorById(tab))) tab = floors[0]?.id || "details";
  ctx.tab = tab;
  const root = clear(ctx.root);
  root.append(header(), tabsBar(floors, tab));
  if (ui.placing) root.append(placingBanner(tab));
  if (tab === "details") root.append(detailsView());
  else if (tab === "fotos") root.append(photosView());
  else if (tab === "opmerkingen") root.append(commentsView());
  else root.append(floorView(floorById(tab)));
}

function header() {
  const p = ctx.bundle.project;
  return h("div", { class: "page-head" },
    h("div", {},
      ctx.readonly ? null : h("a", { href: "#/", class: "back" }, "← Projecten"),
      h("h1", {}, p.name),
      p.description ? h("p", { class: "sub" }, p.description) : null,
      ctx.readonly ? h("p", { class: "sub" }, "Alleen-lezen weergave via een deellink.") : null,
      ctx.bundle.imagesUnavailable ? h("p", { class: "banner warn" }, "De tekeningen en foto's kunnen nu niet worden geladen. De gegevens hieronder zijn wel actueel.") : null),
    ctx.readonly ? null : h("div", { class: "head-actions" },
      h("label", { class: "switch", title: "Beheer: toevoegen, wijzigen en verwijderen" },
        h("input", {
          type: "checkbox", checked: ui.beheer,
          onchange: (e) => { ui.beheer = e.target.checked; ui.placing = null; draw(); },
        }),
        h("span", { class: "track" }), h("span", {}, "Beheer")),
      h("button", { class: "btn", type: "button", onclick: () => forms.shareDialog(ctx.bundle, ctx.reload) },
        p.share_token ? "Gedeeld ✓" : "Delen"),
      ui.beheer ? h("button", { class: "btn", type: "button", onclick: () => forms.projectForm(p, ctx.reload) }, "Project bewerken") : null,
      ui.beheer ? h("button", { class: "btn danger-outline", type: "button", onclick: removeProject }, "Project verwijderen") : null));
}

function tabsBar(floors, tab) {
  const item = (id, text) => h("a", {
    href: ctx.base + "/" + id, role: "tab", class: "tab", "aria-selected": String(id === tab),
  }, text);
  return h("nav", { class: "tabs", role: "tablist" },
    floors.map((f) => item(f.id, f.name)),
    item("details", `Details (${ctx.bundle.details.length})`),
    item("fotos", `Foto's (${ctx.bundle.photos.length})`),
    canComment() || comments().length ? item("opmerkingen", `Opmerkingen (${openComments().length})`) : null,
    isEdit() ? h("button", {
      class: "tab add", type: "button",
      onclick: () => forms.floorForm(ctx.bundle, null, async (row) => { await ctx.reload(); if (row) go(row.id); }),
    }, "+ Plattegrond") : null);
}

function placingBanner(tab) {
  const onFloor = Boolean(floorById(tab));
  return h("div", { class: "banner" },
    h("span", {}, onFloor
      ? `Klik op de plattegrond om ${ui.placing.label} te plaatsen. Je kunt ook eerst een andere plattegrond kiezen.`
      : `Kies een plattegrond en klik op de plek voor ${ui.placing.label}.`),
    h("button", { class: "btn small", type: "button", onclick: () => { ui.placing = null; draw(); } }, "Annuleren"));
}

// --- Plattegrond ------------------------------------------------------------

function floorView(floor) {
  const markers = markersOf((m) => m.floor_id === floor.id)
    .map((m) => ({ m, d: detailById(m.detail_id) })).filter((x) => x.d)
    .sort((a, b) => a.d.number - b.d.number);
  const photos = ctx.bundle.photos.filter((p) => p.floor_id === floor.id && p.x != null);
  const floorComments = comments().filter((c) => c.floor_id === floor.id);
  const floorOpen = floorComments.filter((c) => !c.resolved_at);
  const visibleComments = floorComments.filter((c) => !c.resolved_at || ui.showResolved);

  const img = h("img", { src: url(floor.image_path) || PLACEHOLDER, alt: "Plattegrond " + floor.name, draggable: "false" });
  const layer = h("div", { class: "markers" });
  const plan = h("div", { class: "plan" + (ui.placing ? " placing" : "") }, img, layer);

  if (ui.placing) {
    img.addEventListener("click", (e) => {
      const r = img.getBoundingClientRect();
      place(floor, pct((e.clientX - r.left) / r.width), pct((e.clientY - r.top) / r.height));
    });
  }

  if (ui.showPhotos) {
    for (const p of photos) {
      const el = h("button", {
        class: "marker photo" + (ui.highlight === p.id ? " pulse" : ""), type: "button",
        title: p.caption || `Foto (${label(PHASES, p.phase)})`, "aria-label": "Foto: " + (p.caption || label(PHASES, p.phase)),
      }, cameraSvg());
      bindMarker(el, layer, p, {
        open: () => openPhoto(p, photosSorted(photos)),
        move: (x, y) => run(async () => { await api.updatePhoto(p.id, { x, y }); await ctx.reload(); }),
      });
      layer.append(el);
    }
  }
  if (ui.showComments) {
    for (const c of visibleComments) {
      const el = h("button", {
        class: "marker comment" + (c.resolved_at ? " resolved" : "") + (ui.highlight === c.id ? " pulse" : ""), type: "button",
        title: `${c.author_name}: ${c.body}`, "aria-label": `Opmerking van ${c.author_name}`,
      }, c.resolved_at ? checkSvg() : bubbleSvg());
      bindMarker(el, layer, c, {
        open: () => openComment(c),
        move: (x, y) => run(async () => { await api.moveComment(c.id, x, y); await ctx.reload(); }),
      });
      layer.append(el);
    }
  }
  for (const { m, d } of markers) {
    const el = h("button", {
      class: "marker detail" + (ui.highlight === d.id ? " pulse" : ""), type: "button", title: d.title,
      "aria-label": `Detail ${d.number}: ${d.title}`,
    }, String(d.number));
    bindMarker(el, layer, m, {
      open: () => openDetail(d),
      move: (x, y) => run(async () => { await api.setMarker(ctx.bundle.project.id, d.id, floor.id, x, y); await ctx.reload(); }),
    });
    layer.append(el);
  }
  setTimeout(() => { ui.highlight = null; }, 0);

  const tools = measure.mount({
    plan, img, floor,
    canCalibrate: isEdit(),
    showReference: isEdit(),
    ownerHint: ctx.readonly ? null : "Zet Beheer aan om een referentieafstand in te stellen; daarna kan iedereen meten.",
    onStart: () => { if (ui.placing) { ui.placing = null; draw(); } },
    onSaveScale: async (fields) => { await api.updateFloor(floor, fields); await ctx.reload(); },
  });

  const aside = h("aside", { class: "side" },
    h("h2", {}, floor.name),
    isEdit() ? floorAdmin(floor) : null,
    h("h3", {}, "Details op deze plattegrond"),
    markers.length
      ? h("ol", { class: "list" }, markers.map(({ d }) => h("li", {},
        h("button", { class: "list-item", type: "button", onclick: () => openDetail(d) }, numBadge(d.number), h("span", {}, d.title)))))
      : h("p", { class: "hint" }, "Nog geen details geplaatst."),
    isEdit() ? placeDetailControl(floor, markers) : null,
    h("h3", {}, "Foto's"),
    photos.length
      ? h("label", { class: "check" },
        h("input", { type: "checkbox", checked: ui.showPhotos, onchange: (e) => { ui.showPhotos = e.target.checked; draw(); } }),
        ` Toon foto's op de plattegrond (${photos.length})`)
      : h("p", { class: "hint" }, "Nog geen foto's op deze plattegrond. Open een foto en kies \"Locatie aanwijzen\"."),
    tools.aside,
    commentsAside(floor, floorOpen, floorComments),
    isEdit() ? h("p", { class: "hint" }, "Tip: sleep een bolletje om het te verplaatsen.") : null);

  return h("div", { class: "floor-layout" }, h("div", { class: "plan-col" }, tools.banner, plan), aside);
}

const pct = (f) => Math.round(Math.min(1, Math.max(0, f)) * 1000) / 10;

/** Klik opent; in beheer kan het bolletje versleept worden. */
function bindMarker(el, layer, pos, { open, move }) {
  el.style.left = pos.x + "%";
  el.style.top = pos.y + "%";
  if (!isEdit() || ui.placing) {
    el.addEventListener("click", open);
    return;
  }
  el.classList.add("draggable");
  el.addEventListener("click", (e) => { if (e.detail === 0) open(); }); // toetsenbord
  el.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    const r = layer.getBoundingClientRect();
    const sx = e.clientX, sy = e.clientY;
    let moved = false;
    const at = (ev) => [pct((ev.clientX - r.left) / r.width), pct((ev.clientY - r.top) / r.height)];
    const onMove = (ev) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 4) moved = true;
      if (moved) { const [x, y] = at(ev); el.style.left = x + "%"; el.style.top = y + "%"; }
    };
    const onUp = (ev) => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      if (ev.type === "pointercancel") { el.style.left = pos.x + "%"; el.style.top = pos.y + "%"; return; }
      if (moved) move(...at(ev));
      else open();
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
  });
}

function floorAdmin(floor) {
  const floors = floorsSorted();
  const i = floors.findIndex((f) => f.id === floor.id);
  const moveTo = (j) => run(async () => {
    const order = floors.slice();
    [order[i], order[j]] = [order[j], order[i]];
    await Promise.all(order.map((f, k) => (f.sort_order === k * 10 ? null : api.updateFloor(f, { sort_order: k * 10 }))));
    await ctx.reload();
  });
  return h("div", { class: "admin-row" },
    h("button", { class: "btn small", type: "button", onclick: () => forms.floorForm(ctx.bundle, floor, ctx.reload) }, "Bewerken"),
    h("button", { class: "btn small", type: "button", disabled: i === 0, title: "Tab naar links", onclick: () => moveTo(i - 1) }, "←"),
    h("button", { class: "btn small", type: "button", disabled: i === floors.length - 1, title: "Tab naar rechts", onclick: () => moveTo(i + 1) }, "→"),
    h("button", {
      class: "btn small danger-outline", type: "button",
      onclick: async () => {
        const ok = await confirmModal(`Plattegrond "${floor.name}" verwijderen? De bolletjes op deze plattegrond verdwijnen. Details en foto's blijven bestaan; foto's verliezen alleen hun locatie.`);
        if (ok) run(async () => { await api.deleteFloor(floor); await ctx.reload(); go(""); }, "Plattegrond verwijderd");
      },
    }, "Verwijderen"));
}

function placeDetailControl(floor, markers) {
  const placed = new Set(markers.map(({ d }) => d.id));
  const options = detailsSorted().filter((d) => !placed.has(d.id));
  const sel = select("detail", [["", options.length ? "Bestaand detail plaatsen…" : "Alle details staan al op deze plattegrond"],
    ...options.map((d) => [d.id, `${d.number}. ${d.title}`])], "", { disabled: !options.length });
  sel.addEventListener("change", () => {
    const d = detailById(sel.value);
    if (d) startPlacing("detail", d.id, `detail ${d.number}`, floor.id);
  });
  return h("div", { class: "stack" }, sel,
    h("button", {
      class: "btn small", type: "button",
      onclick: () => forms.detailForm(ctx.bundle, null, async (row) => {
        await ctx.reload();
        if (row) startPlacing("detail", row.id, `detail ${row.number}`, floor.id);
      }),
    }, "+ Nieuw detail en plaatsen"));
}

function startPlacing(kind, id, text, floorId) {
  closeModals();
  measure.stop();
  ui.placing = { kind, id, label: text };
  const target = floorId || (floorById(ctx.tab) ? ctx.tab : floorsSorted()[0]?.id);
  if (!target) { ui.placing = null; toast("Voeg eerst een plattegrond toe.", "error"); return; }
  if (target === ctx.tab) draw(); else go(target);
}

function place(floor, x, y) {
  const p = ui.placing;
  ui.placing = null;
  if (p.kind === "comment") {
    draw();
    forms.commentForm({
      guest: ctx.readonly, floorName: floor.name,
      onSubmit: async ({ body, author }) => {
        const row = await api.addComment({
          token: ctx.readonly ? ctx.shareToken : null, projectId: ctx.bundle.project.id,
          floorId: floor.id, x, y, body, author,
        });
        ui.highlight = row?.id;
        ui.showComments = true;
        await ctx.reload();
        toast("Opmerking geplaatst", "ok");
      },
    });
    return;
  }
  run(async () => {
    if (p.kind === "detail") await api.setMarker(ctx.bundle.project.id, p.id, floor.id, x, y);
    else await api.updatePhoto(p.id, { floor_id: floor.id, x, y });
    ui.highlight = p.kind === "detail" ? p.id : p.id;
    await ctx.reload();
  }, "Geplaatst op " + floor.name);
}

// --- Details ----------------------------------------------------------------

function detailsView() {
  const details = detailsSorted();
  return h("section", { class: "section" },
    h("div", { class: "toolbar" },
      h("h2", {}, "Principedetails"),
      isEdit() ? h("button", {
        class: "btn primary", type: "button",
        onclick: () => forms.detailForm(ctx.bundle, null, async (row) => { await ctx.reload(); if (row) openDetail(detailById(row.id)); }),
      }, "+ Nieuw detail") : null),
    details.length ? h("div", { class: "cards" }, details.map(detailCard))
      : h("p", { class: "hint" }, isEdit() ? "Nog geen details. Voeg er een toe met \"+ Nieuw detail\"." : "Nog geen details."));
}

function detailCard(d) {
  const floors = markersOf((m) => m.detail_id === d.id).map((m) => floorById(m.floor_id)?.name).filter(Boolean);
  const nPhotos = ctx.bundle.photos.filter((p) => p.detail_id === d.id).length;
  return h("button", { class: "card", type: "button", onclick: () => openDetail(d) },
    h("div", { class: "card-img" }, url(d.image_path) ? h("img", { src: url(d.image_path), alt: "", loading: "lazy" }) : h("span", {}, "Geen afbeelding")),
    h("div", { class: "card-body" },
      h("div", { class: "card-title" }, numBadge(d.number), h("strong", {}, d.title)),
      d.description ? h("p", { class: "clamp" }, d.description) : null,
      h("p", { class: "meta" },
        floors.length ? "Op: " + floors.join(", ") : "Nog niet geplaatst",
        nPhotos ? ` · ${nPhotos} foto${nPhotos === 1 ? "" : "'s"}` : "")));
}

export function openDetail(d) {
  if (!d) return;
  closeModals();
  const markers = markersOf((m) => m.detail_id === d.id).map((m) => ({ m, f: floorById(m.floor_id) })).filter((x) => x.f);
  const photos = photosSorted(ctx.bundle.photos.filter((p) => p.detail_id === d.id));
  const edit = isEdit();
  const img = url(d.image_path);
  const pdf = url(d.pdf_path);

  const placedOn = h("div", { class: "chips" },
    markers.length ? markers.map(({ m, f }) => h("span", { class: "chip" },
      h("button", { class: "link", type: "button", onclick: () => { ui.highlight = d.id; closeModals(); go(f.id); } }, f.name),
      edit ? h("button", {
        class: "chip-x", type: "button", title: "Verwijder van " + f.name, "aria-label": "Verwijder van " + f.name,
        onclick: () => run(async () => { await api.deleteMarker(m.id); await ctx.reload(); openDetail(detailById(d.id)); }),
      }, "×") : null))
      : h("span", { class: "hint" }, "Nog niet op een plattegrond geplaatst."));

  let placeSel = null;
  if (edit && ctx.bundle.floors.length) {
    placeSel = select("floor", [["", "Plaatsen op plattegrond…"], ...floorsSorted().map((f) => [f.id, f.name])], "");
    placeSel.addEventListener("change", () => {
      if (placeSel.value) startPlacing("detail", d.id, `detail ${d.number}`, placeSel.value);
    });
  }

  const m = modal({
    title: `${d.number}. ${d.title}`, wide: true,
    content: [
      d.description ? h("p", { class: "lead" }, d.description) : null,
      img ? h("a", { href: img, target: "_blank", rel: "noopener", class: "detail-img", title: "Open op volle grootte" },
        h("img", { src: img, alt: d.title })) : null,
      h("div", { class: "row-wrap" },
        pdf ? h("a", { href: pdf, target: "_blank", rel: "noopener", class: "btn small" }, "Open PDF") : null,
        img ? h("a", { href: img, target: "_blank", rel: "noopener", class: "btn small" }, "Afbeelding op volle grootte") : null),
      h("h3", {}, "Op plattegrond"),
      h("div", { class: "row-wrap" }, placedOn, placeSel),
      h("h3", {}, `Foto's bij dit detail (${photos.length})`),
      photos.length ? photoGrid(photos) : h("p", { class: "hint" }, "Nog geen foto's gekoppeld."),
      edit ? h("div", { class: "form-actions spread" },
        h("button", {
          class: "btn danger-outline", type: "button",
          onclick: async () => {
            m.close();
            const ok = await confirmModal(`Detail ${d.number} "${d.title}" verwijderen? Het bolletje verdwijnt van alle plattegronden. Gekoppelde foto's blijven bestaan, maar zonder koppeling aan dit detail.`);
            if (ok) run(async () => { await api.deleteDetail(d); await ctx.reload(); }, "Detail verwijderd");
          },
        }, "Verwijderen"),
        h("div", { class: "row-wrap" },
          h("button", {
            class: "btn", type: "button",
            onclick: () => { m.close(); forms.photoUploadForm(ctx.bundle, { detail_id: d.id }, async () => { await ctx.reload(); openDetail(detailById(d.id)); }); },
          }, "+ Foto's uploaden"),
          h("button", {
            class: "btn primary", type: "button",
            onclick: () => { m.close(); forms.detailForm(ctx.bundle, d, async () => { await ctx.reload(); openDetail(detailById(d.id)); }); },
          }, "Bewerken"))) : null,
    ],
  });
}

// --- Foto's -----------------------------------------------------------------

function filteredPhotos() {
  const f = ui.filter;
  return photosSorted(ctx.bundle.photos.filter((p) =>
    (!f.phase || p.phase === f.phase) &&
    (!f.kind || p.kind === f.kind) &&
    (!f.detail || (f.detail === "-" ? !p.detail_id : p.detail_id === f.detail)) &&
    (!f.floor || (f.floor === "-" ? !p.floor_id : p.floor_id === f.floor))));
}

function photosView() {
  const list = filteredPhotos();
  const filterSel = (key, options) => {
    const s = select(key, options, ui.filter[key]);
    s.addEventListener("change", () => { ui.filter[key] = s.value; draw(); });
    return s;
  };
  const anyFilter = Object.values(ui.filter).some(Boolean);
  return h("section", { class: "section" },
    h("div", { class: "toolbar" },
      h("h2", {}, "Foto's"),
      isEdit() ? h("button", {
        class: "btn primary", type: "button",
        onclick: () => forms.photoUploadForm(ctx.bundle, {}, ctx.reload),
      }, "+ Foto's uploaden") : null),
    h("div", { class: "filters" },
      filterSel("phase", [["", "Alle bouwfasen"], ...PHASES]),
      filterSel("kind", [["", "Alle soorten"], ...KINDS]),
      filterSel("detail", [["", "Alle details"], ["-", "Zonder detail"], ...detailsSorted().map((d) => [d.id, `${d.number}. ${d.title}`])]),
      filterSel("floor", [["", "Alle plattegronden"], ["-", "Zonder locatie"], ...floorsSorted().map((f) => [f.id, f.name])]),
      anyFilter ? h("button", { class: "btn small", type: "button", onclick: () => { ui.filter = { phase: "", kind: "", detail: "", floor: "" }; draw(); } }, "Filters wissen") : null,
      h("span", { class: "meta" }, `${list.length} van ${ctx.bundle.photos.length}`)),
    list.length ? photoGrid(list)
      : h("p", { class: "hint" }, ctx.bundle.photos.length ? "Geen foto's met deze filters."
        : isEdit() ? "Nog geen foto's. Upload ze met \"+ Foto's uploaden\"." : "Nog geen foto's."));
}

function photoGrid(list) {
  return h("div", { class: "photo-grid" }, list.map((p) =>
    h("button", { class: "photo-tile", type: "button", onclick: () => openPhoto(p, list), title: p.caption || "" },
      h("img", { src: url(p.thumb_path) || url(p.image_path), alt: p.caption || "Foto", loading: "lazy" }),
      h("span", { class: "tags" },
        h("span", { class: "tag phase-" + p.phase }, label(PHASES, p.phase)),
        h("span", { class: "tag" }, label(KINDS, p.kind)),
        p.detail_id && detailById(p.detail_id) ? h("span", { class: "tag num-tag" }, String(detailById(p.detail_id).number)) : null))));
}

export function openPhoto(photo, list = [photo]) {
  closeModals();
  let index = Math.max(0, list.findIndex((p) => p.id === photo.id));
  const m = modal({ title: "", wide: true, content: [] });
  const onKey = (e) => {
    if (e.target.closest("input, textarea, select")) return;
    if (e.key === "ArrowRight") step(1);
    if (e.key === "ArrowLeft") step(-1);
  };
  m.el.addEventListener("keydown", onKey);
  const step = (dir) => { if (list.length > 1) { index = (index + dir + list.length) % list.length; render(); } };

  function render() {
    const p = ctx.bundle.photos.find((x) => x.id === list[index].id) || list[index];
    const d = p.detail_id ? detailById(p.detail_id) : null;
    const f = p.floor_id ? floorById(p.floor_id) : null;
    const edit = isEdit();
    const full = url(p.image_path);
    m.setTitle(p.caption || "Foto");
    clear(m.body).append(
      h("div", { class: "photo-view" },
        list.length > 1 ? h("button", { class: "nav prev", type: "button", "aria-label": "Vorige", onclick: () => step(-1) }, "‹") : null,
        h("a", { href: full, target: "_blank", rel: "noopener", title: "Open op volle grootte" }, h("img", { src: full, alt: p.caption || "Foto" })),
        list.length > 1 ? h("button", { class: "nav next", type: "button", "aria-label": "Volgende", onclick: () => step(1) }, "›") : null),
      h("div", { class: "chips" },
        h("span", { class: "tag phase-" + p.phase }, label(PHASES, p.phase)),
        h("span", { class: "tag" }, label(KINDS, p.kind)),
        p.taken_at ? h("span", { class: "tag light" }, formatDate(p.taken_at)) : null,
        list.length > 1 ? h("span", { class: "meta" }, `${index + 1} / ${list.length}`) : null),
      h("dl", { class: "facts" },
        h("dt", {}, "Detail"),
        h("dd", {}, d ? h("button", { class: "link", type: "button", onclick: () => openDetail(d) }, `${d.number}. ${d.title}`) : "—"),
        h("dt", {}, "Locatie"),
        h("dd", {}, f && p.x != null
          ? h("button", { class: "link", type: "button", onclick: () => { ui.highlight = p.id; ui.showPhotos = true; closeModals(); go(f.id); } }, "Toon op " + f.name)
          : "—")),
      edit ? h("div", { class: "form-actions spread" },
        h("button", {
          class: "btn danger-outline", type: "button",
          onclick: async () => {
            m.close();
            if (await confirmModal("Deze foto definitief verwijderen?")) run(async () => { await api.deletePhoto(p); await ctx.reload(); }, "Foto verwijderd");
          },
        }, "Verwijderen"),
        h("div", { class: "row-wrap" },
          f && p.x != null ? h("button", {
            class: "btn", type: "button",
            onclick: () => run(async () => { await api.updatePhoto(p.id, { floor_id: null, x: null, y: null }); await ctx.reload(); render(); }, "Locatie gewist"),
          }, "Locatie wissen") : null,
          h("button", {
            class: "btn", type: "button",
            onclick: () => startPlacing("photo", p.id, "de foto", p.floor_id || undefined),
          }, f && p.x != null ? "Locatie wijzigen" : "Locatie aanwijzen"),
          h("button", {
            class: "btn primary", type: "button",
            onclick: () => { m.close(); forms.photoEditForm(ctx.bundle, p, async () => { await ctx.reload(); openPhoto(ctx.bundle.photos.find((x) => x.id === p.id) || p, [p]); }); },
          }, "Bewerken"))) : null);
  }
  render();
}

async function removeProject() {
  const p = ctx.bundle.project;
  const ok = await confirmModal(`Project "${p.name}" met alle plattegronden, details en foto's definitief verwijderen? Dit kan niet ongedaan worden gemaakt.`, { confirmLabel: "Project verwijderen" });
  if (!ok) return;
  run(async () => { await api.deleteProject(ctx.bundle); location.hash = "#/"; }, "Project verwijderd");
}

// --- Opmerkingen ------------------------------------------------------------

function commentsAside(floor, floorOpen, floorComments) {
  const resolvedCount = floorComments.length - floorOpen.length;
  return [
    h("h3", {}, "Opmerkingen"),
    floorOpen.length
      ? h("ol", { class: "list" }, commentsSorted(floorOpen).map((c) => h("li", {},
        h("button", { class: "list-item", type: "button", onclick: () => openComment(c) },
          h("span", { class: "num comment-num" }, bubbleSvg()),
          h("span", { class: "comment-line" }, h("strong", {}, c.author_name + ": "), c.body)))))
      : h("p", { class: "hint" }, "Geen open opmerkingen op deze plattegrond."),
    floorComments.length ? h("label", { class: "check" },
      h("input", { type: "checkbox", checked: ui.showComments, onchange: (e) => { ui.showComments = e.target.checked; draw(); } }),
      " Toon opmerkingen op de plattegrond") : null,
    !ctx.readonly && resolvedCount ? h("label", { class: "check" },
      h("input", { type: "checkbox", checked: ui.showResolved, onchange: (e) => { ui.showResolved = e.target.checked; draw(); } }),
      ` Toon afgehandelde (${resolvedCount})`) : null,
    canComment() ? h("button", {
      class: "btn small comment-btn", type: "button",
      onclick: () => startPlacing("comment", null, "je opmerking", floor.id),
    }, bubbleSvg(), "Opmerking plaatsen") : null,
  ];
}

function openComment(c) {
  closeModals();
  const f = floorById(c.floor_id);
  const owner = !ctx.readonly;
  const m = modal({
    title: c.resolved_at ? "Opmerking (afgehandeld)" : "Opmerking",
    content: [
      h("p", { class: "comment-body" }, c.body),
      h("dl", { class: "facts" },
        h("dt", {}, "Van"), h("dd", {}, c.author_name + (c.is_guest ? " (gast)" : "")),
        h("dt", {}, "Geplaatst"), h("dd", {}, formatDateTime(c.created_at)),
        c.resolved_at ? [h("dt", {}, "Afgehandeld"), h("dd", {}, formatDateTime(c.resolved_at))] : null,
        h("dt", {}, "Plek"),
        h("dd", {}, f ? h("button", {
          class: "link", type: "button",
          onclick: () => { ui.highlight = c.id; ui.showComments = true; if (c.resolved_at) ui.showResolved = true; closeModals(); go(f.id); },
        }, "Toon op " + f.name) : "—")),
      owner ? h("div", { class: "form-actions spread" },
        h("button", {
          class: "btn danger-outline", type: "button",
          onclick: async () => {
            m.close();
            if (await confirmModal("Deze opmerking definitief verwijderen?")) {
              run(async () => { await api.deleteComment(c.id); await ctx.reload(); }, "Opmerking verwijderd");
            }
          },
        }, "Verwijderen"),
        h("button", {
          class: "btn primary", type: "button",
          onclick: () => { m.close(); run(async () => { await api.setCommentResolved(c.id, !c.resolved_at); await ctx.reload(); },
            c.resolved_at ? "Opmerking heropend" : "Opmerking afgehandeld"); },
        }, c.resolved_at ? "Heropenen" : "Afhandelen ✓")) : null,
    ],
  });
}

function formatDateTime(d) {
  return d ? new Date(d).toLocaleString("nl-NL", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
}

function commentsView() {
  const all = comments();
  const filter = ctx.readonly ? "open" : ui.commentFilter;
  const list = commentsSorted(all.filter((c) => filter === "all" || (filter === "open" ? !c.resolved_at : c.resolved_at)));
  const sel = select("status", [["open", `Open (${openComments().length})`], ["resolved", `Afgehandeld (${all.length - openComments().length})`], ["all", `Alle (${all.length})`]], filter);
  sel.addEventListener("change", () => { ui.commentFilter = sel.value; draw(); });
  const firstFloor = floorsSorted()[0];
  return h("section", { class: "section" },
    h("div", { class: "toolbar" },
      h("h2", {}, "Opmerkingen"),
      canComment() && firstFloor ? h("button", {
        class: "btn primary", type: "button",
        onclick: () => startPlacing("comment", null, "je opmerking", firstFloor.id),
      }, "+ Opmerking plaatsen") : null),
    !ctx.readonly ? h("div", { class: "filters" }, sel,
      h("span", { class: "meta" }, ctx.bundle.project.share_comments
        ? "Gasten met de deellink kunnen opmerkingen plaatsen."
        : "Opmerkingen van gasten staan uit (zie Delen).")) : null,
    ctx.readonly && ctx.bundle.project.share_comments
      ? h("p", { class: "hint" }, "Kies \"Opmerking plaatsen\" en klik op de plek in de plattegrond waar je opmerking over gaat.") : null,
    list.length
      ? h("ol", { class: "comment-list" }, list.map((c) => {
        const f = floorById(c.floor_id);
        return h("li", {},
          h("button", { class: "comment-card" + (c.resolved_at ? " resolved" : ""), type: "button", onclick: () => openComment(c) },
            h("span", { class: "num comment-num" }, c.resolved_at ? checkSvg() : bubbleSvg()),
            h("span", { class: "comment-main" },
              h("span", { class: "comment-body" }, c.body),
              h("span", { class: "meta" }, `${c.author_name}${c.is_guest ? " (gast)" : ""} · ${formatDateTime(c.created_at)}${f ? " · " + f.name : ""}${c.resolved_at ? " · afgehandeld" : ""}`))));
      }))
      : h("p", { class: "hint" }, filter === "resolved" ? "Nog geen afgehandelde opmerkingen." : "Geen open opmerkingen."));
}
