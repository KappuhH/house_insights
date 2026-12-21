// Meten op een plattegrond: referentieafstand instellen (eigenaar) en afstanden meten (iedereen).
import { h, clear, formModal, field, toast } from "./dom.js";

const SVG = "http://www.w3.org/2000/svg";

// Actief gereedschap: { kind: "measure" | "calibrate", floorId, points: [{x,y}], hover: {x,y}|null }
let tool = null;
let current = null; // { plan, img, floor, svg, labels, banner, render }

export function isActive(floorId) {
  return Boolean(tool && (!floorId || tool.floorId === floorId));
}

export function stop() {
  tool = null;
  current?.render();
}

export const fmt = (m) =>
  m.toLocaleString("nl-NL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " m";

function dims(floor, img) {
  const w = floor.width || img.naturalWidth || 0;
  const hgt = floor.height || img.naturalHeight || 0;
  return w && hgt ? { w, h: hgt } : null;
}

const toPx = (p, d) => ({ x: (p.x / 100) * d.w, y: (p.y / 100) * d.h });
const distPx = (a, b, d) => { const A = toPx(a, d), B = toPx(b, d); return Math.hypot(A.x - B.x, A.y - B.y); };

export function hasScale(floor) {
  return floor.scale_m > 0 && floor.scale_x1 != null;
}

/** Meters per pixel van de plattegrond, of null als er geen (bruikbare) schaal is. */
function metersPerPx(floor, d) {
  if (!hasScale(floor) || !d) return null;
  const px = distPx({ x: floor.scale_x1, y: floor.scale_y1 }, { x: floor.scale_x2, y: floor.scale_y2 }, d);
  return px > 0 ? floor.scale_m / px : null;
}

/**
 * Koppel meten aan een plattegrond.
 * opts: { plan, img, floor, canCalibrate, showReference, ownerHint, onSaveScale(fields), onStart() }
 * Geeft { banner, aside } terug om in de pagina te zetten.
 */
export function mount({ plan, img, floor, canCalibrate, showReference, ownerHint, onSaveScale, onStart }) {
  if (tool && tool.floorId !== floor.id) tool = null;

  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "measure-svg");
  svg.setAttribute("preserveAspectRatio", "none");
  const labels = h("div", { class: "measure-labels" });
  const banner = h("div", { class: "measure-banner", hidden: true });
  const aside = h("div", { class: "measure-aside" });
  plan.append(svg, labels);

  const pointFromEvent = (e) => {
    const r = img.getBoundingClientRect();
    let p = { x: clamp(((e.clientX - r.left) / r.width) * 100), y: clamp(((e.clientY - r.top) / r.height) * 100) };
    const last = tool?.points[tool.points.length - 1];
    const d = dims(floor, img);
    if (e.shiftKey && last && d) {
      // Shift: recht (horizontaal of verticaal) ten opzichte van het vorige punt.
      const dx = Math.abs((p.x - last.x) * d.w), dy = Math.abs((p.y - last.y) * d.h);
      p = dx >= dy ? { x: p.x, y: last.y } : { x: last.x, y: p.y };
    }
    return p;
  };

  plan.addEventListener("click", (e) => {
    if (!tool || tool.floorId !== floor.id) return;
    e.preventDefault();
    e.stopPropagation();
    const p = pointFromEvent(e);
    if (tool.kind === "calibrate") {
      tool.points.push(p);
      if (tool.points.length === 2) return askDistance();
    } else {
      tool.points.push(p);
    }
    render();
  }, true);
  plan.addEventListener("pointermove", (e) => {
    if (!tool || tool.floorId !== floor.id || e.pointerType === "touch") return;
    tool.hover = pointFromEvent(e);
    render();
  });
  plan.addEventListener("pointerleave", () => { if (tool) { tool.hover = null; render(); } });
  img.addEventListener("load", () => render());

  function start(kind) {
    onStart?.();
    tool = { kind, floorId: floor.id, points: [], hover: null };
    render();
  }

  function askDistance() {
    const d = dims(floor, img);
    const [a, b] = tool.points;
    if (!d || distPx(a, b, d) < 10) {
      toast("De twee punten liggen te dicht bij elkaar. Kies een langere maat.", "error");
      tool.points = [];
      return render();
    }
    let saved = false;
    const m = formModal({
      title: "Referentieafstand",
      submitLabel: "Schaal opslaan",
      fields: [
        h("p", { class: "hint" }, "Hoe lang is de lijn die je net hebt getekend in werkelijkheid? Gebruik bij voorkeur een lange, bekende maat, zoals de schaalstok of een maatlijn op de tekening."),
        field("Lengte in meters", h("input", { name: "meters", inputmode: "decimal", required: true, placeholder: "bijv. 5 of 3,60", autocomplete: "off" })),
      ],
      onSubmit: async (fd) => {
        const meters = Number(String(fd.get("meters")).replace(/\s/g, "").replace(",", "."));
        if (!(meters > 0 && meters <= 10000)) throw new Error("Vul een lengte in meters in, bijvoorbeeld 5 of 3,60.");
        await onSaveScale({ scale_x1: round(a.x), scale_y1: round(a.y), scale_x2: round(b.x), scale_y2: round(b.y), scale_m: meters });
        saved = true;
        tool = null;
        toast("Schaal opgeslagen. Iedereen kan nu meten op deze plattegrond.", "ok");
      },
    });
    m.el.addEventListener("close", () => { if (!saved && tool) { tool.points = []; render(); } });
  }

  function render() {
    const d = dims(floor, img);
    const mpp = metersPerPx(floor, d);
    const active = tool && tool.floorId === floor.id ? tool : null;
    plan.classList.toggle("tool", Boolean(active));
    while (svg.firstChild) svg.firstChild.remove();
    clear(labels);
    if (d) svg.setAttribute("viewBox", `0 0 ${d.w} ${d.h}`);

    const line = (a, b, cls) => {
      const A = toPx(a, d), B = toPx(b, d);
      const el = document.createElementNS(SVG, "line");
      el.setAttribute("x1", A.x); el.setAttribute("y1", A.y); el.setAttribute("x2", B.x); el.setAttribute("y2", B.y);
      el.setAttribute("class", cls);
      el.setAttribute("vector-effect", "non-scaling-stroke");
      svg.append(el);
    };
    const dot = (p, cls = "") => labels.append(h("span", { class: "measure-dot " + cls, style: { left: p.x + "%", top: p.y + "%" } }));
    const tag = (a, b, text, cls = "") => labels.append(h("span", {
      class: "measure-label " + cls, style: { left: (a.x + b.x) / 2 + "%", top: (a.y + b.y) / 2 + "%" },
    }, text));

    if (d && showReference && hasScale(floor) && !active) {
      const a = { x: floor.scale_x1, y: floor.scale_y1 }, b = { x: floor.scale_x2, y: floor.scale_y2 };
      line(a, b, "ref");
      dot(a, "ref"); dot(b, "ref");
      tag(a, b, fmt(floor.scale_m) + " (referentie)", "ref");
    }

    let total = 0;
    if (d && active) {
      const pts = active.points;
      const calibrating = active.kind === "calibrate";
      for (let i = 1; i < pts.length; i++) {
        line(pts[i - 1], pts[i], calibrating ? "ref" : "seg");
        const m = mpp ? distPx(pts[i - 1], pts[i], d) * mpp : 0;
        total += m;
        if (mpp && !calibrating) tag(pts[i - 1], pts[i], fmt(m));
      }
      const last = pts[pts.length - 1];
      const r = img.getBoundingClientRect();
      const farEnough = last && active.hover && r.width
        && Math.hypot(((active.hover.x - last.x) / 100) * r.width, ((active.hover.y - last.y) / 100) * r.height) > 12;
      if (farEnough) {
        line(last, active.hover, calibrating ? "ref preview" : "seg preview");
        if (mpp && !calibrating) tag(last, active.hover, fmt(distPx(last, active.hover, d) * mpp), "preview");
      }
      pts.forEach((p) => dot(p, calibrating ? "ref" : ""));
    }

    // Balk boven de plattegrond
    clear(banner);
    banner.hidden = !active;
    if (active) {
      const btn = (text, fn, cls = "btn small") => h("button", { class: cls, type: "button", onclick: fn }, text);
      if (active.kind === "calibrate") {
        banner.append(
          h("span", {}, active.points.length === 0
            ? "Schaal instellen: klik op het begin van een bekende maat, bijvoorbeeld de schaalstok."
            : "Klik nu op het einde van die maat. Houd Shift ingedrukt voor een rechte lijn."),
          btn("Annuleren", () => stop()));
      } else {
        const n = active.points.length;
        banner.append(
          h("span", { class: "measure-total" },
            n < 2 ? (n === 0 ? "Meten: klik op het beginpunt." : "Klik op het volgende punt. Shift = rechte lijn.")
              : [h("strong", {}, "Totaal: " + fmt(total)), n > 2 ? ` (${n - 1} delen)` : "", " · klik verder om door te meten"]),
          h("span", { class: "row-wrap" },
            n ? btn("Ongedaan maken", () => { active.points.pop(); render(); }) : null,
            n ? btn("Opnieuw", () => { active.points = []; render(); }) : null,
            btn("Klaar", () => stop(), "btn small primary")));
      }
    }

    // Zijbalk
    clear(aside).append(h("h3", {}, "Meten"));
    if (hasScale(floor)) {
      aside.append(
        h("button", {
          class: "btn small wide" + (active?.kind === "measure" ? " primary" : ""), type: "button",
          onclick: () => (active?.kind === "measure" ? stop() : start("measure")),
        }, active?.kind === "measure" ? "Stop met meten" : "📏 Afstand meten"),
        h("p", { class: "hint" }, "Klik punten aan op de plattegrond. Maten zijn indicatief; controleer ze op de bouwtekening."));
      if (canCalibrate) {
        aside.append(h("div", { class: "admin-row" },
          h("button", { class: "btn small", type: "button", onclick: () => start("calibrate") }, "Schaal opnieuw instellen"),
          h("button", {
            class: "btn small danger-outline", type: "button",
            onclick: () => onSaveScale({ scale_x1: null, scale_y1: null, scale_x2: null, scale_y2: null, scale_m: null })
              .then(() => toast("Schaal gewist", "ok")).catch((e) => toast(e.message, "error")),
          }, "Schaal wissen")));
      }
    } else if (canCalibrate) {
      aside.append(
        h("p", { class: "hint" }, "Stel eerst een referentieafstand in. Daarna kan iedereen, ook gasten, afstanden meten."),
        h("button", { class: "btn small wide", type: "button", onclick: () => start("calibrate") }, "Schaal instellen"));
    } else {
      aside.append(h("p", { class: "hint" }, ownerHint || "Meten is nog niet beschikbaar: er is nog geen schaal ingesteld."));
    }
  }

  current = { plan, img, floor, render };
  render();
  return { banner, aside };
}

document.addEventListener("keydown", (e) => {
  if (!tool || !current?.plan.isConnected || document.querySelector("dialog[open]")) return;
  if (e.target.closest?.("input, textarea, select")) return;
  if (e.key === "Escape") { stop(); }
  if (e.key === "Backspace" && tool.points.length) { e.preventDefault(); tool.points.pop(); current.render(); }
});

const clamp = (v) => Math.min(100, Math.max(0, v));
const round = (v) => Math.round(v * 100) / 100;
