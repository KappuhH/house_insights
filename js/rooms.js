// Ruimtes op een plattegrond: geometrie, weergave en een tekengereedschap voor veelhoeken.
import { h, clear, toast } from "./dom.js";

const SVG = "http://www.w3.org/2000/svg";

// --- Geometrie (alle punten in % van breedte/hoogte) ------------------------

export function pointInPolygon(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Zwaartepunt van een veelhoek, voor het naamlabel. Valt terug op het gemiddelde bij een ontaarde vorm. */
export function centroid(pts) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const f = pts[j].x * pts[i].y - pts[i].x * pts[j].y;
    a += f; cx += (pts[j].x + pts[i].x) * f; cy += (pts[j].y + pts[i].y) * f;
  }
  if (Math.abs(a) < 1e-6) {
    return { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
  }
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

/** Plek voor het naamlabel: bovenin de ruimte, zodat het niet onder bolletjes in het midden verdwijnt. */
export function labelPoint(pts) {
  const c = centroid(pts);
  const top = Math.min(...pts.map((p) => p.y));
  const bottom = Math.max(...pts.map((p) => p.y));
  // Zoek vanaf de bovenrand omlaag het eerste punt op de middellijn dat binnen de ruimte ligt.
  for (let y = top + 0.5; y < bottom; y += 0.5) if (pointInPolygon(c.x, y, pts)) return { x: c.x, y };
  return c;
}

const area = (pts) => Math.abs(pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p.x * q.y - q.x * p.y; }, 0) / 2);

/** Kleinste ruimte op deze plattegrond die het punt bevat (zo wint een kast in een slaapkamer). */
export function roomAt(rooms, floorId, x, y) {
  if (x == null || y == null) return null;
  let best = null, bestArea = Infinity;
  for (const r of rooms) {
    if (r.floor_id !== floorId || !pointInPolygon(x, y, r.points)) continue;
    const a = area(r.points);
    if (a < bestArea) { best = r; bestArea = a; }
  }
  return best;
}

// --- Weergave ---------------------------------------------------------------

/** SVG met de ruimtes als vlakken; labels komen apart (klikbaar) in de markerlaag. */
export function roomsSvg(rooms, highlightId) {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "rooms-svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  for (const r of rooms) {
    const poly = document.createElementNS(SVG, "polygon");
    poly.setAttribute("points", r.points.map((p) => `${p.x},${p.y}`).join(" "));
    poly.setAttribute("vector-effect", "non-scaling-stroke");
    poly.setAttribute("class", "room" + (r.id === highlightId ? " pulse" : ""));
    svg.append(poly);
  }
  return svg;
}

// --- Tekenen ----------------------------------------------------------------

// Actief tekengereedschap: { floorId, points, hover, onDone(points) }
let tool = null;
let current = null; // { plan, render }

export const isDrawing = (floorId) => Boolean(tool && (!floorId || tool.floorId === floorId));

export function startDraw(floorId, onDone) {
  tool = { floorId, points: [], hover: null, onDone };
}

export function stopDraw() {
  tool = null;
  current?.render();
}

function finish() {
  if (!tool || tool.points.length < 3) return toast("Een ruimte heeft minstens 3 punten nodig.", "error");
  const { points, onDone } = tool;
  tool = null;
  current?.render();
  onDone(points.map((p) => ({ x: round(p.x), y: round(p.y) })));
}

/** Koppel het tekengereedschap aan een plattegrond. Geeft de balk terug die boven de plattegrond hoort. */
export function mountDraw({ plan, img, floor }) {
  if (tool && tool.floorId !== floor.id) tool = null;
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "draw-svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("preserveAspectRatio", "none");
  const dots = h("div", { class: "measure-labels" });
  const banner = h("div", { class: "draw-banner", hidden: true });
  plan.append(svg, dots);

  const rect = () => img.getBoundingClientRect();
  const pointFromEvent = (e) => {
    const r = rect();
    let p = { x: clamp(((e.clientX - r.left) / r.width) * 100), y: clamp(((e.clientY - r.top) / r.height) * 100) };
    const last = tool?.points[tool.points.length - 1];
    if (e.shiftKey && last) {
      const dx = Math.abs(p.x - last.x) * r.width, dy = Math.abs(p.y - last.y) * r.height;
      p = dx >= dy ? { x: p.x, y: last.y } : { x: last.x, y: p.y };
    }
    return p;
  };
  const nearFirst = (e) => {
    const first = tool?.points[0];
    if (!first || tool.points.length < 3) return false;
    const r = rect();
    return Math.hypot(e.clientX - (r.left + (first.x / 100) * r.width), e.clientY - (r.top + (first.y / 100) * r.height)) < 14;
  };

  plan.addEventListener("click", (e) => {
    if (!tool || tool.floorId !== floor.id) return;
    e.preventDefault();
    e.stopPropagation();
    if (nearFirst(e)) return finish();
    tool.points.push(pointFromEvent(e));
    render();
  }, true);
  plan.addEventListener("dblclick", (e) => {
    if (!tool || tool.floorId !== floor.id) return;
    e.preventDefault();
    // De dubbelklik heeft al een punt toegevoegd; dat dubbele punt halen we weg.
    const pts = tool.points;
    if (pts.length > 3) {
      const a = pts[pts.length - 1], b = pts[pts.length - 2];
      if (Math.hypot(a.x - b.x, a.y - b.y) < 0.5) pts.pop();
    }
    finish();
  }, true);
  plan.addEventListener("pointermove", (e) => {
    if (!tool || tool.floorId !== floor.id || e.pointerType === "touch") return;
    tool.hover = pointFromEvent(e);
    render();
  });
  plan.addEventListener("pointerleave", () => { if (tool) { tool.hover = null; render(); } });

  function render() {
    const active = tool && tool.floorId === floor.id ? tool : null;
    plan.classList.toggle("drawing", Boolean(active));
    while (svg.firstChild) svg.firstChild.remove();
    clear(dots);
    banner.hidden = !active;
    clear(banner);
    if (!active) return;

    const pts = active.points;
    const all = active.hover ? [...pts, active.hover] : pts;
    if (all.length >= 2) {
      const poly = document.createElementNS(SVG, all.length >= 3 ? "polygon" : "polyline");
      poly.setAttribute("points", all.map((p) => `${p.x},${p.y}`).join(" "));
      poly.setAttribute("vector-effect", "non-scaling-stroke");
      poly.setAttribute("class", "drawing-shape");
      svg.append(poly);
    }
    pts.forEach((p, i) => dots.append(h("span", {
      class: "measure-dot draw" + (i === 0 && pts.length >= 3 ? " close" : ""), style: { left: p.x + "%", top: p.y + "%" },
    })));

    const btn = (text, fn, cls = "btn small") => h("button", { class: cls, type: "button", onclick: fn }, text);
    banner.append(
      h("span", {}, pts.length === 0
        ? "Ruimte tekenen: klik op de hoeken van de ruimte. Shift = rechte lijn."
        : pts.length < 3 ? "Klik op de volgende hoek."
          : "Klik op het eerste punt, dubbelklik of kies Klaar om de ruimte te sluiten."),
      h("span", { class: "row-wrap" },
        pts.length ? btn("Ongedaan maken", () => { pts.pop(); render(); }) : null,
        btn("Annuleren", () => stopDraw()),
        pts.length >= 3 ? btn("Klaar", finish, "btn small primary") : null));
  }

  current = { plan, render };
  render();
  return { banner };
}

document.addEventListener("keydown", (e) => {
  if (!tool || !current?.plan.isConnected || document.querySelector("dialog[open]")) return;
  if (e.target.closest?.("input, textarea, select")) return;
  if (e.key === "Escape") stopDraw();
  if (e.key === "Enter") finish();
  if (e.key === "Backspace" && tool.points.length) { e.preventDefault(); tool.points.pop(); current.render(); }
});

const clamp = (v) => Math.min(100, Math.max(0, v));
const round = (v) => Math.round(v * 100) / 100;
