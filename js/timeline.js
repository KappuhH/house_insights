// Tijdlijn met foto's: gebruikt op de openbare tijdlijnpagina en in de tab Tijdlijn van een project.
import { h, clear, modal } from "./dom.js";
import { PHASES, label } from "./constants.js";

const day = (p) => p.taken_at || String(p.created_at || "").slice(0, 10);
const parseDay = (d) => { const [y, m, dd] = d.split("-").map(Number); return new Date(y, (m || 1) - 1, dd || 1); };
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const monthName = (d) => cap(parseDay(d).toLocaleDateString("nl-NL", { month: "long", year: "numeric" }));
const dayName = (d) => cap(parseDay(d).toLocaleDateString("nl-NL", { weekday: "long", day: "numeric", month: "long", year: "numeric" }));
const sorted = (photos) => [...photos].sort((a, b) =>
  day(b).localeCompare(day(a)) || String(b.created_at).localeCompare(String(a.created_at)));

/**
 * opts: { photos, urls, emptyText, onEditPhoto(photo) (optioneel, alleen eigenaar) }
 * Nieuwste foto's bovenaan, per maand en per dag gegroepeerd.
 */
export function timelineView({ photos, urls, emptyText, onEditPhoto }) {
  const root = h("div", { class: "timeline-wrap" });
  let phase = "";

  function render() {
    const all = sorted(photos);
    const list = all.filter((p) => !phase || p.phase === phase);
    const phasesUsed = PHASES.filter(([k]) => all.some((p) => p.phase === k));
    clear(root);
    if (!all.length) {
      root.append(h("p", { class: "hint timeline-empty" }, emptyText || "Er staan nog geen foto's op de tijdlijn."));
      return;
    }
    if (phasesUsed.length > 1) {
      root.append(h("div", { class: "timeline-filter", role: "group", "aria-label": "Filter op bouwfase" },
        [["", "Alles"], ...phasesUsed].map(([k, text]) => h("button", {
          class: "pill" + (phase === k ? " on" : ""), type: "button", "aria-pressed": String(phase === k),
          onclick: () => { phase = k; render(); },
        }, text))));
    }

    // Groeperen: maand -> dag -> foto's
    const months = [];
    for (const p of list) {
      const d = day(p), m = d.slice(0, 7);
      let month = months[months.length - 1];
      if (!month || month.key !== m) months.push(month = { key: m, label: monthName(d), days: [] });
      let dd = month.days[month.days.length - 1];
      if (!dd || dd.key !== d) month.days.push(dd = { key: d, photos: [] });
      dd.photos.push(p);
    }

    const tl = h("ol", { class: "timeline" });
    for (const month of months) {
      tl.append(h("li", { class: "tl-month" }, h("h2", {}, month.label)));
      for (const d of month.days) {
        const phases = [...new Set(d.photos.map((p) => p.phase))];
        tl.append(h("li", { class: "tl-day" },
          h("span", { class: "tl-dot", "aria-hidden": "true" }),
          h("div", { class: "tl-card" },
            h("div", { class: "tl-head" },
              h("time", { datetime: d.key }, dayName(d.key)),
              h("span", { class: "row-wrap" }, phases.map((k) => h("span", { class: "tag phase-" + k }, label(PHASES, k))))),
            h("div", { class: "tl-photos n" + Math.min(d.photos.length, 3) }, d.photos.map((p) => h("figure", {},
              h("button", { class: "tl-photo", type: "button", onclick: () => lightbox(list, p) },
                urls[p.image_path] || urls[p.thumb_path]
                  ? h("img", { src: urls[p.thumb_path] && d.photos.length > 1 ? urls[p.thumb_path] : urls[p.image_path] || urls[p.thumb_path], alt: p.caption || "Foto", loading: "lazy" })
                  : h("span", { class: "tl-noimg" }, "Afbeelding niet beschikbaar")),
              p.caption || onEditPhoto ? h("figcaption", {},
                p.caption || null,
                onEditPhoto ? h("button", { class: "link small", type: "button", onclick: () => onEditPhoto(p) }, "Bewerken") : null) : null))))));
      }
    }
    root.append(tl);
  }

  function lightbox(list, photo) {
    let i = Math.max(0, list.findIndex((p) => p.id === photo.id));
    const m = modal({ title: "", wide: true, content: [] });
    const step = (dir) => { if (list.length > 1) { i = (i + dir + list.length) % list.length; show(); } };
    m.el.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
    });
    function show() {
      const p = list[i];
      const src = urls[p.image_path] || urls[p.thumb_path];
      m.setTitle(p.caption || dayName(day(p)));
      clear(m.body).append(
        h("div", { class: "photo-view" },
          list.length > 1 ? h("button", { class: "nav prev", type: "button", "aria-label": "Vorige", onclick: () => step(-1) }, "‹") : null,
          src ? h("img", { src, alt: p.caption || "Foto" }) : h("p", { class: "hint" }, "Afbeelding niet beschikbaar"),
          list.length > 1 ? h("button", { class: "nav next", type: "button", "aria-label": "Volgende", onclick: () => step(1) }, "›") : null),
        h("div", { class: "chips" },
          h("span", { class: "tag phase-" + p.phase }, label(PHASES, p.phase)),
          h("span", { class: "tag light" }, dayName(day(p))),
          list.length > 1 ? h("span", { class: "meta" }, `${i + 1} / ${list.length}`) : null));
    }
    show();
  }

  render();
  return root;
}

/** Openbare tijdlijnpagina (via de tijdlijnlink). */
export function timelinePage(root, data) {
  const { project, photos, urls = {} } = data;
  const dates = photos.map(day).sort();
  clear(root).append(
    h("header", { class: "tl-hero" },
      h("p", { class: "eyebrow" }, "Volg de bouw"),
      h("h1", {}, project.name),
      project.description ? h("p", { class: "sub" }, project.description) : null,
      photos.length ? h("p", { class: "meta" },
        `${photos.length} foto${photos.length === 1 ? "" : "'s"}` +
        (dates.length ? ` · ${parseDay(dates[0]).toLocaleDateString("nl-NL", { month: "long", year: "numeric" })} – ${parseDay(dates[dates.length - 1]).toLocaleDateString("nl-NL", { month: "long", year: "numeric" })}` : "")) : null,
      data.imagesUnavailable ? h("p", { class: "banner warn" }, "De foto's kunnen nu niet worden geladen. Probeer het later opnieuw.") : null),
    timelineView({ photos, urls, emptyText: "Er staan nog geen foto's op deze tijdlijn. Kom later nog eens kijken!" }),
    h("p", { class: "tl-footer" }, "Gemaakt met BuildStory"));
}
