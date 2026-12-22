// Kleine DOM-helpers. Alle tekst gaat via textContent, dus gebruikersinvoer wordt nooit als HTML gelezen.

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  let value;
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "value") value = v;
    else if (k === "dataset") Object.assign(el.dataset, v);
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (typeof v === "boolean") el[k] = v;
    else el.setAttribute(k, v);
  }
  append(el, children);
  if (value !== undefined) el.value = value;
  return el;
}

export function append(el, children) {
  for (const c of [children].flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

export function clear(el) {
  while (el.firstChild) el.firstChild.remove();
  return el;
}

/** options: [value, label] of { group: "Naam", options: [[value, label], ...] } voor een optgroup. */
export function select(name, options, current, extra = {}) {
  const opt = ([v, text]) => h("option", { value: v, selected: String(v) === String(current ?? "") }, text);
  return h("select", { name, ...extra },
    options.map((o) => (Array.isArray(o) ? opt(o) : o.options.length ? h("optgroup", { label: o.group }, o.options.map(opt)) : null)));
}

export function field(labelText, control, hint) {
  return h("label", { class: "field" }, h("span", { class: "field-label" }, labelText), control,
    hint ? h("small", { class: "field-hint" }, hint) : null);
}

/** Open een modaal venster. Geeft { el, body, close } terug. */
export function modal({ title, content, wide = false, onClose } = {}) {
  const body = h("div", { class: "modal-body" });
  const closeBtn = h("button", { class: "icon-btn", type: "button", "aria-label": "Sluiten", title: "Sluiten" }, "×");
  const dlg = h("dialog", { class: "modal" + (wide ? " wide" : "") },
    h("div", { class: "modal-inner" },
      h("div", { class: "modal-head" }, h("h2", {}, title || ""), closeBtn),
      body));
  append(body, content);
  closeBtn.addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener("close", () => { dlg.remove(); onClose?.(); });
  document.body.append(dlg);
  dlg.showModal();
  return { el: dlg, body, close: () => dlg.close(), setTitle: (t) => { dlg.querySelector(".modal-head h2").textContent = t; } };
}

/**
 * Formulier in een modaal venster. onSubmit(formData, form) mag een Promise teruggeven;
 * fouten worden in het venster getoond. Bij succes sluit het venster.
 */
export function formModal({ title, fields, submitLabel = "Opslaan", onSubmit, wide = false, danger = false }) {
  const error = h("p", { class: "form-error", role: "alert", hidden: true });
  const submit = h("button", { class: danger ? "btn danger" : "btn primary", type: "submit" }, submitLabel);
  const cancel = h("button", { class: "btn", type: "button" }, "Annuleren");
  const form = h("form", { class: "form", novalidate: false }, fields, error,
    h("div", { class: "form-actions" }, cancel, submit));
  const m = modal({ title, content: form, wide });
  cancel.addEventListener("click", () => m.close());
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    error.hidden = true;
    submit.disabled = true;
    const old = submit.textContent;
    submit.textContent = "Bezig…";
    try {
      const result = await onSubmit(new FormData(form), form, (msg) => { submit.textContent = msg; });
      if (result !== false) m.close();
    } catch (err) {
      console.error(err);
      error.textContent = err.message || String(err);
      error.hidden = false;
    } finally {
      submit.disabled = false;
      submit.textContent = old;
    }
  });
  setTimeout(() => form.querySelector("input:not([type=hidden]), textarea, select")?.focus(), 0);
  return { ...m, form };
}

export function confirmModal(message, { title = "Weet je het zeker?", confirmLabel = "Verwijderen", danger = true } = {}) {
  return new Promise((resolve) => {
    let ok = false;
    const yes = h("button", { class: danger ? "btn danger" : "btn primary", type: "button" }, confirmLabel);
    const no = h("button", { class: "btn", type: "button" }, "Annuleren");
    const m = modal({
      title,
      content: [h("p", {}, message), h("div", { class: "form-actions" }, no, yes)],
      onClose: () => resolve(ok),
    });
    no.addEventListener("click", () => m.close());
    yes.addEventListener("click", () => { ok = true; m.close(); });
    setTimeout(() => no.focus(), 0);
  });
}

let toastTimer;
export function toast(message, kind = "info") {
  let el = document.getElementById("toast");
  if (!el) { el = h("div", { id: "toast", role: "status", popover: "manual" }); document.body.append(el); }
  el.className = "toast " + kind;
  el.textContent = message;
  // Als popover tonen, zodat de melding ook boven een open venster verschijnt.
  if (el.showPopover) { try { el.hidePopover(); } catch { /* was niet open */ } el.showPopover(); }
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.classList.remove("show"); try { el.hidePopover?.(); } catch { /* al dicht */ } },
    kind === "error" ? 6000 : 3000);
}

export function formatDate(d) {
  if (!d) return "";
  const date = new Date(d.length === 10 ? d + "T12:00:00" : d);
  return date.toLocaleDateString("nl-NL", { day: "numeric", month: "short", year: "numeric" });
}
