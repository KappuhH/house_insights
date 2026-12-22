// Projectweergave: plattegronden met bolletjes, details en foto's. Ook gebruikt voor de alleen-lezen deellink.
import { h, clear, modal, confirmModal, toast, select, formatDate } from "./dom.js";
import * as api from "./api.js";
import * as forms from "./forms.js";
import * as measure from "./measure.js";
import * as rooms from "./rooms.js";
import { timelineView } from "./timeline.js";
import { PHASES, label } from "./constants.js";

const ui = {
  beheer: false,
  placing: null,      // { kind: "detail"|"photo", id, label }
  highlight: null,    // id van een foto/detail om op te laten lichten
  showPhotos: true,
  showComments: true,
  showResolved: false,
  commentFilter: "open", // open | resolved | all
  showRooms: true,
  hiddenLayers: new Set(), // laag-id's (of "none:<plattegrond-id>") die verborgen zijn op de plattegrond
  activeLayer: {},         // plattegrond-id -> laag-id voor nieuwe plaatsingen
  filter: { phase: "", detail: "", floor: "", room: "", layer: "", timeline: "" },
  selecting: false,       // foto's selecteren in de tab Foto's
  selected: new Set(),
  detailFilter: { room: "", layer: "" },
  projectId: null,
};
const emptyFilter = () => ({ phase: "", detail: "", floor: "", room: "", layer: "", timeline: "" });

let ctx; // { root, bundle, readonly, tab, base, reload, go }

// Lege plattegrond (4:3) als de afbeelding niet beschikbaar is, zodat bolletjes toch zichtbaar blijven.
const PLACEHOLDER = "data:image/svg+xml," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200"><rect width="100%" height="100%" fill="#ece9e1"/></svg>');

export function renderProject(c) {
  if (ui.projectId !== c.bundle.project.id) {
    ui.projectId = c.bundle.project.id;
    ui.placing = null;
    ui.highlight = null;
    ui.filter = emptyFilter();
    ui.detailFilter = { room: "", layer: "" };
    ui.hiddenLayers = new Set();
    ui.activeLayer = {};
    ui.selecting = false;
    ui.selected = new Set();
    rooms.stopDraw();
  }
  if (c.readonly) ui.beheer = false;
  if (!ui.beheer) ui.selecting = false;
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
const allRooms = () => ctx.bundle.rooms || [];
const allLayers = () => ctx.bundle.layers || [];
const roomById = (id) => allRooms().find((r) => r.id === id);
const layerById = (id) => allLayers().find((l) => l.id === id);
const byName = (a, b) => a.name.localeCompare(b.name, "nl");
const roomsOf = (floorId) => allRooms().filter((r) => r.floor_id === floorId).sort(byName);
const layersOf = (floorId) => allLayers().filter((l) => l.floor_id === floorId)
  .sort((a, b) => a.sort_order - b.sort_order || byName(a, b));
const layerKey = (name) => name.trim().toLocaleLowerCase("nl");
const layerVisible = (floorId, layerId) => !ui.hiddenLayers.has(layerId || "none:" + floorId);
/** Ruimte van een foto: zelf gekozen, anders volgens de locatie op de plattegrond. */
const photoRoom = (p) => (p.room_id && roomById(p.room_id)) || (p.x != null ? rooms.roomAt(allRooms(), p.floor_id, p.x, p.y) : null);
const autoRoom = (p) => (p.x != null ? rooms.roomAt(allRooms(), p.floor_id, p.x, p.y) : null);
const markerRoom = (m) => rooms.roomAt(allRooms(), m.floor_id, m.x, m.y);
const layerStyle = (id) => { const l = id && layerById(id); return l ? `--layer:${l.color}` : null; };
const timelinePhotos = () => ctx.bundle.photos.filter((p) => p.on_timeline);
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
  if (!tab || (!["details", "fotos", "tijdlijn", "opmerkingen"].includes(tab) && !floorById(tab))) tab = floors[0]?.id || "details";
  ctx.tab = tab;
  const root = clear(ctx.root);
  root.append(header(), tabsBar(floors, tab));
  if (ui.placing) root.append(placingBanner(tab));
  if (tab === "details") root.append(detailsView());
  else if (tab === "fotos") root.append(photosView());
  else if (tab === "tijdlijn") root.append(timelineTab());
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
    !ctx.readonly || timelinePhotos().length ? item("tijdlijn", `Tijdlijn (${timelinePhotos().length})`) : null,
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
  const allMarkers = markersOf((m) => m.floor_id === floor.id)
    .map((m) => ({ m, d: detailById(m.detail_id) })).filter((x) => x.d)
    .sort((a, b) => a.d.number - b.d.number);
  const allPhotos = ctx.bundle.photos.filter((p) => p.floor_id === floor.id && p.x != null);
  const markers = allMarkers.filter(({ m }) => layerVisible(floor.id, m.layer_id));
  const photos = allPhotos.filter((p) => layerVisible(floor.id, p.layer_id));
  const floorRooms = roomsOf(floor.id);
  const floorLayers = layersOf(floor.id);
  const floorComments = comments().filter((c) => c.floor_id === floor.id);
  const floorOpen = floorComments.filter((c) => !c.resolved_at);
  const visibleComments = floorComments.filter((c) => !c.resolved_at || ui.showResolved);

  const img = h("img", { src: url(floor.image_path) || PLACEHOLDER, alt: "Plattegrond " + floor.name, draggable: "false" });
  const layer = h("div", { class: "markers" });
  const plan = h("div", { class: "plan" + (ui.placing ? " placing" : "") }, img,
    ui.showRooms && floorRooms.length ? rooms.roomsSvg(floorRooms, ui.highlight) : null, layer);

  if (ui.showRooms) {
    for (const r of floorRooms) {
      const c = rooms.labelPoint(r.points);
      layer.append(h("button", {
        class: "room-label" + (ui.highlight === r.id ? " pulse" : ""), type: "button",
        style: { left: c.x + "%", top: c.y + "%" }, title: "Ruimte " + r.name, onclick: () => openRoom(r),
      }, r.name));
    }
  }

  if (ui.placing) {
    img.addEventListener("click", (e) => {
      const r = img.getBoundingClientRect();
      place(floor, pct((e.clientX - r.left) / r.width), pct((e.clientY - r.top) / r.height));
    });
  }

  if (ui.showPhotos) {
    for (const p of photos) {
      const el = h("button", {
        class: "marker photo" + (p.layer_id ? " in-layer" : "") + (ui.highlight === p.id ? " pulse" : ""), type: "button",
        style: layerStyle(p.layer_id),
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
      class: "marker detail" + (m.layer_id ? " in-layer" : "") + (ui.highlight === d.id ? " pulse" : ""), type: "button",
      style: layerStyle(m.layer_id), title: d.title + (m.layer_id && layerById(m.layer_id) ? ` (laag: ${layerById(m.layer_id).name})` : ""),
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
    onStart: () => { rooms.stopDraw(); if (ui.placing) { ui.placing = null; draw(); } },
    onSaveScale: async (fields) => { await api.updateFloor(floor, fields); await ctx.reload(); },
  });

  const drawing = rooms.mountDraw({ plan, img, floor });

  const aside = h("aside", { class: "side" },
    h("h2", {}, floor.name),
    isEdit() ? floorAdmin(floor) : null,
    layersAside(floor, floorLayers, allMarkers, allPhotos),
    h("h3", {}, "Details op deze plattegrond"),
    markers.length
      ? h("ol", { class: "list" }, markers.map(({ d }) => h("li", {},
        h("button", { class: "list-item", type: "button", onclick: () => openDetail(d) }, numBadge(d.number), h("span", {}, d.title)))))
      : h("p", { class: "hint" }, "Nog geen details geplaatst."),
    isEdit() ? placeDetailControl(floor, markers) : null,
    h("h3", {}, "Foto's"),
    allPhotos.length
      ? h("label", { class: "check" },
        h("input", { type: "checkbox", checked: ui.showPhotos, onchange: (e) => { ui.showPhotos = e.target.checked; draw(); } }),
        ` Toon foto's op de plattegrond (${photos.length})`)
      : h("p", { class: "hint" }, "Nog geen foto's op deze plattegrond. Open een foto en kies \"Locatie aanwijzen\"."),
    roomsAside(floor, floorRooms),
    tools.aside,
    commentsAside(floor, floorOpen, floorComments),
    isEdit() ? h("p", { class: "hint" }, "Tip: sleep een bolletje om het te verplaatsen.") : null);

  return h("div", { class: "floor-layout" }, h("div", { class: "plan-col" }, tools.banner, drawing.banner, plan), aside);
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
  rooms.stopDraw();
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
  const active = layerById(ui.activeLayer[floor.id])?.floor_id === floor.id ? ui.activeLayer[floor.id] : null;
  run(async () => {
    if (p.kind === "detail") {
      const exists = ctx.bundle.markers.some((m) => m.detail_id === p.id && m.floor_id === floor.id);
      await api.setMarker(ctx.bundle.project.id, p.id, floor.id, x, y, exists || !active ? {} : { layer_id: active });
    } else {
      const photo = ctx.bundle.photos.find((x) => x.id === p.id);
      const sameFloor = photo?.floor_id === floor.id;
      // De locatie bepaalt voortaan de ruimte; een laag blijft staan op dezelfde plattegrond.
      const fields = { floor_id: floor.id, x, y, room_id: null };
      if (!(sameFloor && photo.layer_id)) fields.layer_id = active;
      await api.updatePhoto(p.id, fields);
    }
    ui.highlight = p.id;
    await ctx.reload();
  }, "Geplaatst op " + floor.name);
}

// --- Lagen ------------------------------------------------------------------

function layersAside(floor, floorLayers, allMarkers, allPhotos) {
  if (!floorLayers.length && !isEdit()) return null;
  const count = (id) => allMarkers.filter(({ m }) => (m.layer_id || null) === id).length
    + allPhotos.filter((p) => (p.layer_id || null) === id).length;
  const toggle = (key) => h("input", {
    type: "checkbox", checked: !ui.hiddenLayers.has(key),
    onchange: (e) => { if (e.target.checked) ui.hiddenLayers.delete(key); else ui.hiddenLayers.add(key); draw(); },
  });
  const row = (key, name, color, n, layer) => h("li", { class: "layer-row" },
    h("label", { class: "check" }, toggle(key),
      h("span", { class: "swatch-dot" + (color ? "" : " none"), style: color ? "background:" + color : null }),
      h("span", {}, name), h("span", { class: "meta" }, String(n))),
    layer && isEdit() ? h("button", {
      class: "icon-btn", type: "button", title: "Laag bewerken", "aria-label": "Laag " + name + " bewerken",
      onclick: () => layerEdit(floor, layer),
    }, "✎") : null);

  const box = h("div", { class: "layers-aside" }, h("h3", {}, "Lagen"));
  if (floorLayers.length) {
    box.append(h("ul", { class: "layer-list" },
      floorLayers.map((l) => row(l.id, l.name, l.color, count(l.id), l)),
      row("none:" + floor.id, "Zonder laag", null, count(null))));
    if (floorLayers.length > 1) {
      box.append(h("div", { class: "row-wrap small-links" },
        h("button", { class: "link", type: "button", onclick: () => { for (const l of floorLayers) ui.hiddenLayers.delete(l.id); ui.hiddenLayers.delete("none:" + floor.id); draw(); } }, "Alles tonen"),
        h("button", { class: "link", type: "button", onclick: () => { for (const l of floorLayers) ui.hiddenLayers.add(l.id); ui.hiddenLayers.add("none:" + floor.id); draw(); } }, "Alles verbergen")));
    }
  } else {
    box.append(h("p", { class: "hint" }, "Groepeer bolletjes en foto's in lagen, zoals Technische details of Ideeën, en zet ze aan of uit."));
  }
  if (isEdit()) {
    if (floorLayers.length) {
      const sel = select("active_layer", [["", "Geen laag"], ...floorLayers.map((l) => [l.id, l.name])], ui.activeLayer[floor.id] || "");
      sel.addEventListener("change", () => { ui.activeLayer[floor.id] = sel.value || null; });
      box.append(h("label", { class: "field inline" }, h("span", {}, "Nieuw geplaatst in"), sel));
    }
    box.append(h("button", {
      class: "btn small", type: "button",
      onclick: () => forms.layerForm(ctx.bundle, floor, null, async (row) => {
        await ctx.reload();
        if (row) toast(`Laag "${row.name}" toegevoegd`, "ok");
      }),
    }, "+ Laag"));
  }
  return box;
}

function layerEdit(floor, layer) {
  const m = modal({
    title: "Laag " + layer.name,
    content: [
      h("p", {}, "Wijzig de naam of kleur, of verwijder de laag. Bij verwijderen blijven bolletjes en foto's bestaan, zonder laag."),
      h("div", { class: "form-actions spread" },
        h("button", {
          class: "btn danger-outline", type: "button",
          onclick: async () => {
            m.close();
            if (await confirmModal(`Laag "${layer.name}" van ${floor.name} verwijderen? Bolletjes en foto's in deze laag blijven bestaan, zonder laag.`)) {
              run(async () => { await api.deleteLayer(layer.id); await ctx.reload(); }, "Laag verwijderd");
            }
          },
        }, "Verwijderen"),
        h("button", {
          class: "btn primary", type: "button",
          onclick: () => { m.close(); forms.layerForm(ctx.bundle, floor, layer, ctx.reload); },
        }, "Naam of kleur wijzigen")),
    ],
  });
}

function layerSelect(floorId, current, onChange) {
  const sel = select("layer", [["", "Geen laag"], ...layersOf(floorId).map((l) => [l.id, l.name])], current || "",
    { class: "small-select", "aria-label": "Laag" });
  sel.addEventListener("change", () => onChange(sel.value || null));
  return sel;
}

// --- Ruimtes ----------------------------------------------------------------

function roomsAside(floor, floorRooms) {
  if (!floorRooms.length && !isEdit()) return null;
  const nPhotos = (r) => ctx.bundle.photos.filter((p) => photoRoom(p)?.id === r.id).length;
  return h("div", { class: "rooms-aside" },
    h("h3", {}, "Ruimtes"),
    floorRooms.length ? [
      h("label", { class: "check" },
        h("input", { type: "checkbox", checked: ui.showRooms, onchange: (e) => { ui.showRooms = e.target.checked; draw(); } }),
        ` Toon ruimtes (${floorRooms.length})`),
      h("ul", { class: "list" }, floorRooms.map((r) => h("li", {},
        h("button", { class: "list-item", type: "button", onclick: () => openRoom(r) },
          h("span", { class: "room-dot" }), h("span", {}, r.name),
          nPhotos(r) ? h("span", { class: "meta" }, `${nPhotos(r)} foto${nPhotos(r) === 1 ? "" : "'s"}`) : null)))),
    ] : h("p", { class: "hint" }, "Teken ruimtes, zoals Keuken of Badkamer. Foto's en details zijn daarna op ruimte te filteren."),
    isEdit() ? h("button", { class: "btn small", type: "button", onclick: () => drawRoom(floor) }, "+ Ruimte tekenen") : null);
}

function drawRoom(floor, existing = null) {
  closeModals();
  measure.stop();
  ui.placing = null;
  ui.showRooms = true;
  rooms.startDraw(floor.id, (points) => {
    if (existing) {
      run(async () => { await api.updateRoom(existing.id, { points }); ui.highlight = existing.id; await ctx.reload(); }, "Ruimte opnieuw getekend");
      return;
    }
    forms.roomForm(null, async (name) => {
      const row = await api.createRoom(ctx.bundle.project.id, floor.id, { name, points });
      ui.highlight = row?.id;
      await ctx.reload();
      toast(`Ruimte "${name}" opgeslagen`, "ok");
    });
  });
  if (ctx.tab === floor.id) draw(); else go(floor.id);
}

function detailsInRoom(r) {
  const ids = new Set(markersOf((m) => m.floor_id === r.floor_id && rooms.pointInPolygon(m.x, m.y, r.points)).map((m) => m.detail_id));
  return detailsSorted().filter((d) => ids.has(d.id));
}

function openRoom(r) {
  closeModals();
  const f = floorById(r.floor_id);
  const photos = photosSorted(ctx.bundle.photos.filter((p) => photoRoom(p)?.id === r.id));
  const details = detailsInRoom(r);
  const edit = isEdit();
  const m = modal({
    title: r.name, wide: true,
    content: [
      h("p", { class: "sub" }, "Ruimte op " + (f?.name || "?")),
      h("div", { class: "row-wrap" },
        f ? h("button", { class: "btn small", type: "button", onclick: () => { ui.highlight = r.id; ui.showRooms = true; closeModals(); if (ctx.tab === f.id) draw(); else go(f.id); } }, "Toon op plattegrond") : null,
        h("button", { class: "btn small", type: "button", onclick: () => { ui.filter = { ...emptyFilter(), room: r.id }; closeModals(); go("fotos"); } }, "Open in Foto's")),
      h("h3", {}, `Details in deze ruimte (${details.length})`),
      details.length
        ? h("ol", { class: "list" }, details.map((d) => h("li", {},
          h("button", { class: "list-item", type: "button", onclick: () => openDetail(d) }, numBadge(d.number), h("span", {}, d.title)))))
        : h("p", { class: "hint" }, "Geen details geplaatst binnen deze ruimte."),
      h("h3", {}, `Foto's (${photos.length})`),
      photos.length ? photoGrid(photos) : h("p", { class: "hint" }, "Nog geen foto's in deze ruimte."),
      edit ? h("div", { class: "form-actions spread" },
        h("button", {
          class: "btn danger-outline", type: "button",
          onclick: async () => {
            m.close();
            if (await confirmModal(`Ruimte "${r.name}" verwijderen? Foto's en details blijven bestaan.`)) {
              run(async () => { await api.deleteRoom(r.id); await ctx.reload(); }, "Ruimte verwijderd");
            }
          },
        }, "Verwijderen"),
        h("div", { class: "row-wrap" },
          f ? h("button", { class: "btn", type: "button", onclick: () => drawRoom(f, r) }, "Opnieuw tekenen") : null,
          h("button", {
            class: "btn", type: "button",
            onclick: () => { m.close(); forms.roomForm(r, async (name) => { await api.updateRoom(r.id, { name }); await ctx.reload(); openRoom(roomById(r.id)); }); },
          }, "Hernoemen"),
          h("button", {
            class: "btn primary", type: "button",
            onclick: () => { m.close(); forms.photoUploadForm(ctx.bundle, { room_id: r.id }, async () => { await ctx.reload(); openRoom(roomById(r.id)); }); },
          }, "+ Foto's uploaden"))) : null,
    ],
  });
}

// Keuzelijsten voor de filters in de tabs Details en Foto's.
function roomFilterOptions() {
  return [["", "Alle ruimtes"], ["-", "Zonder ruimte"], ...floorsSorted().map((f) => ({
    group: f.name, options: roomsOf(f.id).map((r) => [r.id, r.name]),
  }))];
}
function layerFilterOptions() {
  const names = new Map();
  for (const l of allLayers()) if (!names.has(layerKey(l.name))) names.set(layerKey(l.name), l.name);
  return [["", "Alle lagen"], ["-", "Zonder laag"],
    ...[...names].sort((a, b) => a[1].localeCompare(b[1], "nl")).map(([k, n]) => ["n:" + k, n])];
}
const layerMatches = (value, layerId) => {
  if (!value) return true;
  const l = layerId && layerById(layerId);
  return value === "-" ? !l : Boolean(l) && "n:" + layerKey(l.name) === value;
};

// --- Details ----------------------------------------------------------------

function detailsView() {
  const all = detailsSorted();
  const f = ui.detailFilter;
  if (f.room && f.room !== "-" && !roomById(f.room)) f.room = "";
  const details = all.filter((d) => {
    const ms = markersOf((m) => m.detail_id === d.id);
    const inRoom = f.room === "-" ? ms.every((m) => !markerRoom(m))
      : !f.room || ms.some((m) => markerRoom(m)?.id === f.room);
    const inLayer = !f.layer || (f.layer === "-" ? !ms.length || ms.some((m) => layerMatches("-", m.layer_id)) : ms.some((m) => layerMatches(f.layer, m.layer_id)));
    return inRoom && inLayer;
  });
  const filterSel = (key, options) => {
    const sel = select(key, options, f[key]);
    sel.addEventListener("change", () => { f[key] = sel.value; draw(); });
    return sel;
  };
  const anyFilter = f.room || f.layer;
  return h("section", { class: "section" },
    h("div", { class: "toolbar" },
      h("h2", {}, "Principedetails"),
      isEdit() ? h("button", {
        class: "btn primary", type: "button",
        onclick: () => forms.detailForm(ctx.bundle, null, async (row) => { await ctx.reload(); if (row) openDetail(detailById(row.id)); }),
      }, "+ Nieuw detail") : null),
    all.length && (allRooms().length || allLayers().length) ? h("div", { class: "filters" },
      allRooms().length ? filterSel("room", roomFilterOptions()) : null,
      allLayers().length ? filterSel("layer", layerFilterOptions()) : null,
      anyFilter ? h("button", { class: "btn small", type: "button", onclick: () => { ui.detailFilter = { room: "", layer: "" }; draw(); } }, "Filters wissen") : null,
      h("span", { class: "meta" }, `${details.length} van ${all.length}`)) : null,
    details.length ? h("div", { class: "cards" }, details.map(detailCard))
      : h("p", { class: "hint" }, all.length ? "Geen details met deze filters."
        : isEdit() ? "Nog geen details. Voeg er een toe met \"+ Nieuw detail\"." : "Nog geen details."));
}

function detailCard(d) {
  const floors = markersOf((m) => m.detail_id === d.id).filter((m) => floorById(m.floor_id))
    .map((m) => floorById(m.floor_id).name + (markerRoom(m) ? " · " + markerRoom(m).name : ""));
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
    markers.length ? markers.map(({ m, f }) => h("span", { class: "chip", style: layerStyle(m.layer_id) },
      m.layer_id && layerById(m.layer_id) ? h("span", { class: "swatch-dot" }) : null,
      h("button", { class: "link", type: "button", onclick: () => { ui.highlight = d.id; ui.hiddenLayers.delete(m.layer_id || "none:" + f.id); closeModals(); go(f.id); } },
        f.name + (markerRoom(m) ? " · " + markerRoom(m).name : "")),
      edit && layersOf(f.id).length ? layerSelect(f.id, m.layer_id, (layerId) => run(async () => {
        await api.updateMarker(m.id, { layer_id: layerId }); await ctx.reload(); openDetail(detailById(d.id));
      }, "Laag aangepast")) : !edit && m.layer_id && layerById(m.layer_id) ? h("span", { class: "meta" }, layerById(m.layer_id).name) : null,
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
    (!f.detail || (f.detail === "-" ? !p.detail_id : p.detail_id === f.detail)) &&
    (!f.floor || (f.floor === "-" ? p.x == null : p.floor_id === f.floor)) &&
    (!f.room || (f.room === "-" ? !photoRoom(p) : photoRoom(p)?.id === f.room)) &&
    layerMatches(f.layer, p.layer_id) &&
    (!f.timeline || (f.timeline === "ja") === Boolean(p.on_timeline))));
}

function photosView() {
  if (ui.filter.room && ui.filter.room !== "-" && !roomById(ui.filter.room)) ui.filter.room = "";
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
      isEdit() ? h("div", { class: "row-wrap" },
        ctx.bundle.photos.length ? h("button", {
          class: "btn" + (ui.selecting ? " active" : ""), type: "button",
          onclick: () => { ui.selecting = !ui.selecting; ui.selected = new Set(); draw(); },
        }, ui.selecting ? "Selecteren stoppen" : "Selecteren") : null,
        h("button", {
          class: "btn primary", type: "button",
          onclick: () => forms.photoUploadForm(ctx.bundle, {}, ctx.reload),
        }, "+ Foto's uploaden")) : null),
    isEdit() && ui.selecting ? selectionBar(list) : null,
    h("div", { class: "filters" },
      filterSel("phase", [["", "Alle bouwfasen"], ...PHASES]),
      filterSel("detail", [["", "Alle details"], ["-", "Zonder detail"], ...detailsSorted().map((d) => [d.id, `${d.number}. ${d.title}`])]),
      filterSel("floor", [["", "Alle plattegronden"], ["-", "Zonder locatie"], ...floorsSorted().map((f) => [f.id, f.name])]),
      allRooms().length ? filterSel("room", roomFilterOptions()) : null,
      allLayers().length ? filterSel("layer", layerFilterOptions()) : null,
      !ctx.readonly ? filterSel("timeline", [["", "Tijdlijn: alle"], ["ja", "Op de tijdlijn"], ["nee", "Niet op de tijdlijn"]]) : null,
      anyFilter ? h("button", { class: "btn small", type: "button", onclick: () => { ui.filter = emptyFilter(); draw(); } }, "Filters wissen") : null,
      h("span", { class: "meta" }, `${list.length} van ${ctx.bundle.photos.length}`)),
    list.length ? photoGrid(list, isEdit() && ui.selecting)
      : h("p", { class: "hint" }, ctx.bundle.photos.length ? "Geen foto's met deze filters."
        : isEdit() ? "Nog geen foto's. Upload ze met \"+ Foto's uploaden\"." : "Nog geen foto's."));
}

function photoGrid(list, selecting = false) {
  return h("div", { class: "photo-grid" }, list.map((p) => {
    const layer = p.layer_id && layerById(p.layer_id);
    const picked = selecting && ui.selected.has(p.id);
    return h("button", {
      class: "photo-tile" + (selecting ? " selecting" : "") + (picked ? " picked" : ""), type: "button",
      title: p.caption || "", "aria-pressed": selecting ? String(picked) : null,
      onclick: () => {
        if (!selecting) return openPhoto(p, list);
        if (ui.selected.has(p.id)) ui.selected.delete(p.id); else ui.selected.add(p.id);
        draw();
      },
    },
      h("img", { src: url(p.thumb_path) || url(p.image_path), alt: p.caption || "Foto", loading: "lazy" }),
      selecting ? h("span", { class: "pick", "aria-hidden": "true" }, picked ? "✓" : "") : null,
      p.on_timeline && !ctx.readonly ? h("span", { class: "tl-badge", title: "Op de tijdlijn" }, "Tijdlijn") : null,
      h("span", { class: "tags" },
        h("span", { class: "tag phase-" + p.phase }, label(PHASES, p.phase)),
        layer ? h("span", { class: "tag layer-tag", style: layerStyle(layer.id) }, h("span", { class: "swatch-dot" }), layer.name) : null,
        p.detail_id && detailById(p.detail_id) ? h("span", { class: "tag num-tag" }, String(detailById(p.detail_id).number)) : null));
  }));
}

/**
 * Velden om een foto in een laag te zetten, of een foutmelding als dat niet kan.
 * Een laag hoort bij een plattegrond: een foto met een locatie kan alleen in een laag van die plattegrond.
 */
function layerAssignment(p, layer) {
  if (!layer) return { fields: { layer_id: null } };
  const floorName = (id) => floorById(id)?.name || "?";
  if (p.x != null && p.floor_id !== layer.floor_id) return { error: `staat op ${floorName(p.floor_id)}` };
  const room = p.room_id && roomById(p.room_id);
  if (p.x == null && room && room.floor_id !== layer.floor_id) return { error: `hoort bij ruimte ${room.name} op ${floorName(room.floor_id)}` };
  return { fields: p.x != null ? { layer_id: layer.id } : { floor_id: layer.floor_id, layer_id: layer.id } };
}

async function assignLayer(photos, layerId) {
  const layer = layerId ? layerById(layerId) : null;
  const skipped = [];
  let done = 0;
  for (const p of photos) {
    const r = layerAssignment(p, layer);
    if (r.error) { skipped.push(`${p.caption || "Foto"} ${r.error}`); continue; }
    await api.updatePhoto(p.id, r.fields);
    done++;
  }
  await ctx.reload();
  return { done, skipped };
}

/** Grouped laagkeuze: per plattegrond, met "Geen laag". */
function layerOptions(first = ["", "Geen laag"]) {
  return [first, ...floorsSorted().map((f) => ({ group: f.name, options: layersOf(f.id).map((l) => [l.id, l.name]) }))];
}

function selectionBar(list) {
  const visible = new Set(list.map((p) => p.id));
  for (const id of ui.selected) if (!ctx.bundle.photos.some((p) => p.id === id)) ui.selected.delete(id);
  const n = ui.selected.size;
  const chosen = () => ctx.bundle.photos.filter((p) => ui.selected.has(p.id));
  const sel = select("bulk_layer", layerOptions(["", "— Kies een laag —"]), "", { "aria-label": "Laag voor geselecteerde foto's" });
  sel.append(h("option", { value: "-" }, "Uit laag halen"));
  return h("div", { class: "selection-bar" },
    h("strong", {}, n ? `${n} geselecteerd` : "Klik foto's aan om ze te selecteren"),
    h("button", { class: "link", type: "button", onclick: () => { for (const id of visible) ui.selected.add(id); draw(); } }, `Alles (${list.length})`),
    n ? h("button", { class: "link", type: "button", onclick: () => { ui.selected.clear(); draw(); } }, "Niets") : null,
    allLayers().length ? h("span", { class: "row-wrap" }, sel, h("button", {
      class: "btn small primary", type: "button", disabled: !n,
      onclick: () => {
        if (!sel.value) return toast("Kies eerst een laag.", "error");
        run(async () => {
          const { done, skipped } = await assignLayer(chosen(), sel.value === "-" ? null : sel.value);
          ui.selected.clear();
          draw();
          if (skipped.length) {
            toast(`${done} foto${done === 1 ? "" : "'s"} bijgewerkt. ${skipped.length} overgeslagen omdat de laag op een andere plattegrond ligt:\n` + skipped.join("\n"), "error");
          } else {
            toast(sel.value === "-" ? `${done} foto${done === 1 ? "" : "'s"} uit de laag gehaald` : `${done} foto${done === 1 ? "" : "'s"} in laag "${layerById(sel.value)?.name}" gezet`, "ok");
          }
        });
      },
    }, "Toewijzen")) : h("span", { class: "hint" }, "Maak eerst een laag aan op een plattegrond (Beheer → Lagen → + Laag)."),
    h("span", { class: "row-wrap" },
      h("button", { class: "btn small", type: "button", disabled: !n, onclick: () => setTimeline(chosen(), true) }, "Op tijdlijn"),
      h("button", { class: "btn small", type: "button", disabled: !n, onclick: () => setTimeline(chosen(), false) }, "Van tijdlijn")));
}

function setTimeline(photos, on) {
  run(async () => {
    const todo = photos.filter((p) => Boolean(p.on_timeline) !== on);
    for (const p of todo) await api.updatePhoto(p.id, { on_timeline: on });
    ui.selected.clear();
    await ctx.reload();
    toast(`${photos.length} foto${photos.length === 1 ? "" : "'s"} ${on ? "op de tijdlijn gezet" : "van de tijdlijn gehaald"}`, "ok");
  });
}

// --- Tijdlijn ---------------------------------------------------------------

function timelineTab() {
  const p = ctx.bundle.project;
  const list = timelinePhotos();
  const link = p.timeline_token ? api.appUrl() + "#/tijdlijn/" + p.timeline_token : null;
  return h("section", { class: "section" },
    h("div", { class: "toolbar" },
      h("div", {},
        h("h2", {}, "Tijdlijn"),
        !ctx.readonly ? h("p", { class: "sub" }, "Een aparte pagina voor geïnteresseerden die de bouw willen volgen. Alleen de foto's die je op de tijdlijn zet zijn te zien, geen plattegronden of details.") : null),
      !ctx.readonly ? h("div", { class: "row-wrap" },
        link ? h("a", { class: "btn", href: link, target: "_blank", rel: "noopener" }, "Bekijk als bezoeker") : null,
        h("button", { class: "btn primary", type: "button", onclick: () => forms.timelineShareDialog(ctx.bundle, ctx.reload) },
          p.timeline_token ? "Tijdlijn gedeeld ✓" : "Tijdlijn delen")) : null),
    !ctx.readonly ? h("p", { class: "hint" }, isEdit()
      ? "Zet foto's op de tijdlijn met het vinkje \"Op tijdlijn\" bij een foto, of selecteer er meerdere in de tab Foto's."
      : "Zet Beheer aan om foto's op de tijdlijn te zetten of eraf te halen.") : null,
    timelineView({
      photos: list, urls: ctx.bundle.urls,
      emptyText: ctx.readonly ? "Er staan nog geen foto's op de tijdlijn." : "Nog geen foto's op de tijdlijn. Open een foto en zet het vinkje \"Op tijdlijn\" aan.",
      onEditPhoto: isEdit() ? (photo) => openPhoto(ctx.bundle.photos.find((x) => x.id === photo.id) || photo, photosSorted(list)) : null,
    }));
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
        p.taken_at ? h("span", { class: "tag light" }, formatDate(p.taken_at)) : null,
        list.length > 1 ? h("span", { class: "meta" }, `${index + 1} / ${list.length}`) : null),
      h("dl", { class: "facts" },
        h("dt", {}, "Detail"),
        h("dd", {}, d ? h("button", { class: "link", type: "button", onclick: () => openDetail(d) }, `${d.number}. ${d.title}`) : "—"),
        allRooms().length ? [h("dt", {}, "Ruimte"), h("dd", {}, photoRoom(p)
          ? h("button", { class: "link", type: "button", onclick: () => openRoom(photoRoom(p)) }, photoRoom(p).name) : "—")] : null,
        edit && allLayers().length ? [h("dt", {}, "Laag"), h("dd", {}, (() => {
          const sel = select("photo_layer", layerOptions(), p.layer_id || "", { "aria-label": "Laag van deze foto", class: "small-select wide" });
          sel.addEventListener("change", () => run(async () => {
            const r = layerAssignment(p, sel.value ? layerById(sel.value) : null);
            if (r.error) { sel.value = p.layer_id || ""; throw new Error(`Deze foto ${r.error}. Kies een laag op die plattegrond of wis eerst de locatie.`); }
            await api.updatePhoto(p.id, r.fields);
            await ctx.reload();
            render();
          }, "Laag aangepast"));
          return sel;
        })())]
          : p.layer_id && layerById(p.layer_id) ? [h("dt", {}, "Laag"), h("dd", { style: layerStyle(p.layer_id) },
            h("span", { class: "swatch-dot" }), " " + layerById(p.layer_id).name)] : null,
        edit ? [h("dt", {}, "Tijdlijn"), h("dd", {}, h("label", { class: "check" },
          h("input", {
            type: "checkbox", name: "on_timeline", checked: Boolean(p.on_timeline),
            onchange: (e) => run(async () => { await api.updatePhoto(p.id, { on_timeline: e.target.checked }); await ctx.reload(); render(); },
              e.target.checked ? "Op de tijdlijn gezet" : "Van de tijdlijn gehaald"),
          }), " Op tijdlijn"))]
          : !ctx.readonly && p.on_timeline ? [h("dt", {}, "Tijdlijn"), h("dd", {}, "Op de tijdlijn")] : null,
        h("dt", {}, "Locatie"),
        h("dd", {}, f && p.x != null
          ? h("button", { class: "link", type: "button", onclick: () => { ui.highlight = p.id; ui.showPhotos = true; ui.hiddenLayers.delete(p.layer_id || "none:" + f.id); closeModals(); go(f.id); } }, "Toon op " + f.name)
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
            onclick: () => { m.close(); forms.photoEditForm(ctx.bundle, p, async () => { await ctx.reload(); openPhoto(ctx.bundle.photos.find((x) => x.id === p.id) || p, [p]); }, autoRoom(p)); },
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
