// Router, inloggen en projectenoverzicht.
import { configured } from "./supabase.js";
import * as api from "./api.js";
import { h, clear, formModal, field, toast, formatDate } from "./dom.js";
import { renderProject } from "./project.js";
import * as forms from "./forms.js";
import { timelinePage } from "./timeline.js";

const app = document.getElementById("app");
const userBox = document.getElementById("user-box");
const state = { session: null, bundle: null, bundleKey: null, seq: 0 };

function routeParts() {
  return location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
}

async function route() {
  const seq = ++state.seq;
  const [a, b, c] = routeParts();
  if (!configured) return setupView();
  if (a === "share" && b) {
    renderUser(null);
    return projectRoute(seq, { key: "share:" + b, load: () => api.loadShared(b), readonly: true, shareToken: b, base: `#/share/${encodeURIComponent(b)}`, tab: c });
  }
  if ((a === "tijdlijn" || a === "timeline") && b) {
    renderUser(null);
    return timelineRoute(seq, b);
  }
  if (!state.session) { renderUser(null); state.bundle = null; state.bundleKey = null; return authView(); }
  renderUser(state.session.user);
  if (a === "p" && b) {
    return projectRoute(seq, { key: "p:" + b, load: () => api.loadProject(b), readonly: false, base: `#/p/${encodeURIComponent(b)}`, tab: c });
  }
  state.bundleKey = null;
  return projectsView(seq);
}

function renderUser(user) {
  clear(userBox);
  if (!user) return;
  userBox.append(
    h("span", { class: "user-email" }, user.email || ""),
    h("button", { class: "btn small", type: "button", onclick: () => api.auth.signOut().catch((e) => toast(e.message, "error")) }, "Uitloggen"));
}

function loading(text = "Laden…") {
  clear(app).append(h("p", { class: "loading" }, text));
}

function errorView(err, back = true) {
  clear(app).append(h("div", { class: "empty" },
    h("h2", {}, "Er ging iets mis"),
    h("p", {}, err.message || String(err)),
    back ? h("a", { class: "btn", href: "#/" }, "Naar projecten") : null));
}

// --- Project ----------------------------------------------------------------

async function projectRoute(seq, { key, load, readonly, shareToken, base, tab }) {
  try {
    if (state.bundleKey !== key || !state.bundle) {
      loading();
      const bundle = await load();
      if (seq !== state.seq) return;
      state.bundle = bundle;
      state.bundleKey = key;
    }
    const show = (t) => renderProject({
      root: app, bundle: state.bundle, readonly, shareToken, base, tab: t,
      go: (next) => {
        const target = base + (next ? "/" + next : "");
        if (location.hash === target) show(next); else location.hash = target;
      },
      reload: async () => {
        const fresh = await load();
        if (state.bundleKey !== key) return;
        state.bundle = fresh;
        show(routeParts()[2]);
      },
    });
    show(tab);
    document.title = state.bundle.project.name + " – BuildStory";
  } catch (err) {
    console.error(err);
    if (seq === state.seq) errorView(err, !readonly);
  }
}

// --- Openbare tijdlijn ------------------------------------------------------

async function timelineRoute(seq, token) {
  state.bundleKey = null;
  document.title = "Tijdlijn – BuildStory";
  loading();
  try {
    const data = await api.loadTimeline(token);
    if (seq !== state.seq) return;
    timelinePage(app, data);
    document.title = data.project.name + " – tijdlijn – BuildStory";
  } catch (err) {
    console.error(err);
    if (seq === state.seq) errorView(err, false);
  }
}

// --- Projectenoverzicht -----------------------------------------------------

async function projectsView(seq) {
  document.title = "Projecten – BuildStory";
  loading();
  let projects;
  try {
    projects = await api.listProjects();
  } catch (err) {
    return errorView(err, false);
  }
  if (seq !== state.seq) return;
  const add = () => forms.projectForm(null, (row) => { location.hash = "#/p/" + row.id; });
  clear(app).append(
    h("div", { class: "page-head" },
      h("div", {}, h("h1", {}, "Mijn projecten")),
      h("div", { class: "head-actions" }, h("button", { class: "btn primary", type: "button", onclick: add }, "+ Nieuw project"))),
    projects.length
      ? h("div", { class: "cards" }, projects.map((p) => h("a", { class: "card project", href: "#/p/" + p.id },
        h("div", { class: "card-body" },
          h("div", { class: "card-title" }, h("strong", {}, p.name),
            h("span", { class: "row-wrap" },
              p.open_comments ? h("span", { class: "tag comment-tag" }, `${p.open_comments} open opmerking${p.open_comments === 1 ? "" : "en"}`) : null,
              p.share_token ? h("span", { class: "tag light" }, "Gedeeld") : null,
              p.timeline_token ? h("span", { class: "tag light" }, "Tijdlijn gedeeld") : null)),
          p.description ? h("p", { class: "clamp" }, p.description) : null,
          h("p", { class: "meta" }, "Aangemaakt " + formatDate(p.created_at))))))
      : h("div", { class: "empty" },
        h("h2", {}, "Nog geen projecten"),
        h("p", {}, "Maak een project aan en upload daarin je plattegronden, principedetails en foto's."),
        h("button", { class: "btn primary", type: "button", onclick: add }, "+ Nieuw project")));
}

// --- Inloggen ---------------------------------------------------------------

function authView(mode = "login") {
  document.title = "Inloggen – BuildStory";
  const titles = { login: "Inloggen", signup: "Account aanmaken", reset: "Wachtwoord vergeten" };
  const msg = h("p", { class: "form-error", role: "alert", hidden: true });
  const info = h("p", { class: "form-info", hidden: true });
  const email = h("input", { type: "email", name: "email", required: true, autocomplete: "email" });
  const password = h("input", {
    type: "password", name: "password", required: mode !== "reset", minlength: "8",
    autocomplete: mode === "signup" ? "new-password" : "current-password",
  });
  const submit = h("button", { class: "btn primary wide", type: "submit" }, titles[mode]);
  const form = h("form", { class: "form" },
    field("E-mailadres", email),
    mode !== "reset" ? field("Wachtwoord", password, mode === "signup" ? "Minimaal 8 tekens." : null) : null,
    msg, info, submit);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    msg.hidden = info.hidden = true;
    submit.disabled = true;
    try {
      if (mode === "login") await api.auth.signIn(email.value.trim(), password.value);
      if (mode === "signup") {
        const res = await api.auth.signUp(email.value.trim(), password.value);
        if (!res.session) { info.textContent = "Bijna klaar: bevestig je e-mailadres via de link in je mail en log daarna in."; info.hidden = false; }
      }
      if (mode === "reset") {
        await api.auth.resetPassword(email.value.trim());
        info.textContent = "Als dit adres bij ons bekend is, ontvang je een e-mail met een link om je wachtwoord opnieuw in te stellen.";
        info.hidden = false;
      }
    } catch (err) {
      msg.textContent = err.message;
      msg.hidden = false;
    } finally {
      submit.disabled = false;
    }
  });
  const link = (text, m) => h("button", { class: "link", type: "button", onclick: () => authView(m) }, text);
  clear(app).append(h("div", { class: "auth" },
    h("div", { class: "auth-card" },
      h("div", { class: "auth-logo" },
        h("img", { src: "assets/brand/logo.svg", alt: "" }),
        h("h1", { class: "wordmark" }, "Build", h("span", {}, "Story"))),
      h("p", { class: "sub" }, "Het verhaal van je verbouwing: plattegronden, principedetails en bouwfoto's op één plek."),
      h("h2", {}, titles[mode]),
      form,
      h("p", { class: "auth-links" },
        mode === "login" ? [link("Wachtwoord vergeten?", "reset"), " · ", link("Account aanmaken", "signup")] : link("Terug naar inloggen", "login")))));
  email.focus();
}

function newPasswordDialog() {
  formModal({
    title: "Nieuw wachtwoord instellen",
    fields: [field("Nieuw wachtwoord", h("input", { type: "password", name: "password", required: true, minlength: "8", autocomplete: "new-password" }), "Minimaal 8 tekens.")],
    onSubmit: async (fd) => {
      await api.auth.updatePassword(String(fd.get("password")));
      toast("Wachtwoord gewijzigd", "ok");
    },
  });
}

// --- Niet ingesteld ---------------------------------------------------------

function setupView() {
  clear(app).append(h("div", { class: "empty" },
    h("h2", {}, "Nog niet gekoppeld aan Supabase"),
    h("p", {}, "Vul in js/config.js de Supabase URL en de publieke sleutel in. Zie de README voor de stappen.")));
}

// --- Start ------------------------------------------------------------------

async function start() {
  window.addEventListener("hashchange", route);
  if (configured) {
    try {
      state.session = await api.auth.session();
    } catch (err) {
      console.error(err);
    }
    api.auth.onChange((event, session) => {
      const was = state.session?.user?.id;
      state.session = session;
      if (event === "PASSWORD_RECOVERY") newPasswordDialog();
      if (event === "SIGNED_OUT") { state.bundle = null; state.bundleKey = null; }
      if ((session?.user?.id || null) !== (was || null)) {
        state.bundle = null;
        state.bundleKey = null;
        if (event === "SIGNED_IN" && /access_token|type=/.test(location.hash)) history.replaceState(null, "", location.pathname + "#/");
        route();
      }
    });
  }
  route();
}

start();
