// Nagebootste Supabase-client (in het geheugen) voor browsertests zonder echte Supabase.
// Wordt in tests geladen vóór de app en zet window.__SUPABASE_MOCK__.
(() => {
  const uid = () => crypto.randomUUID();
  const now = () => new Date().toISOString();
  const delay = (v) => new Promise((r) => setTimeout(() => r(v), 5));
  const db = { projects: [], floors: [], details: [], detail_markers: [], photos: [], comments: [], rooms: [], layers: [] };
  const files = new Map();
  const objectUrls = new Map();
  const users = new Map();
  let session = null;
  const listeners = new Set();
  const emit = (ev) => listeners.forEach((cb) => cb(ev, session));
  window.__MOCK_DB__ = db;
  window.__MOCK_FILES__ = files;

  const defaults = {
    projects: () => ({ owner_id: session?.user.id, description: "", share_token: null, timeline_token: null, share_comments: true }),
    comments: () => ({ author_name: "Gast", is_guest: true, resolved_at: null }),
    floors: () => ({ sort_order: 0, width: null, height: null, scale_x1: null, scale_y1: null, scale_x2: null, scale_y2: null, scale_m: null }),
    details: () => ({ description: "", image_path: null, pdf_path: null }),
    detail_markers: () => ({ layer_id: null }),
    rooms: () => ({}),
    layers: () => ({ color: "#2f5a41", sort_order: 0 }),
    photos: () => ({ on_timeline: false, room_id: null, layer_id: null, caption: "", phase: "algemeen", kind: "overzicht", detail_id: null, floor_id: null, x: null, y: null, thumb_path: null, taken_at: null }),
  };
  const ownProject = (pid) => db.projects.some((p) => p.id === pid && p.owner_id === session?.user.id);
  const visible = (table, r) => (table === "projects" ? r.owner_id === session?.user.id : ownProject(r.project_id));

  function cascade(table, row) {
    if (table === "projects") {
      for (const t of ["floors", "details", "detail_markers", "photos", "comments", "rooms", "layers"]) db[t] = db[t].filter((r) => r.project_id !== row.id);
    }
    if (table === "floors") {
      db.detail_markers = db.detail_markers.filter((m) => m.floor_id !== row.id);
      db.comments = db.comments.filter((c) => c.floor_id !== row.id);
      db.rooms = db.rooms.filter((r) => r.floor_id !== row.id);
      db.layers = db.layers.filter((r) => r.floor_id !== row.id);
      for (const p of db.photos) if (p.floor_id === row.id) Object.assign(p, { floor_id: null, x: null, y: null, room_id: null, layer_id: null });
    }
    if (table === "layers") {
      for (const m of [...db.detail_markers, ...db.photos]) if (m.layer_id === row.id) m.layer_id = null;
    }
    if (table === "rooms") {
      for (const p of db.photos) if (p.room_id === row.id) p.room_id = null;
    }
    if (table === "details") {
      db.detail_markers = db.detail_markers.filter((m) => m.detail_id !== row.id);
      for (const p of db.photos) if (p.detail_id === row.id) p.detail_id = null;
    }
  }

  function validate(table, r, prev) {
    if (table === "photos" && prev && prev.floor_id !== r.floor_id) {
      if (r.room_id === prev.room_id) r.room_id = null;
      if (r.layer_id === prev.layer_id) r.layer_id = null;
    }
    if (table === "photos" && !r.floor_id) { r.room_id = null; r.layer_id = null; }
    for (const [col, t] of [["layer_id", "layers"], ["room_id", "rooms"]]) {
      if (r[col] && !db[t].some((x) => x.id === r[col] && x.floor_id === r.floor_id)) return `insert or update violates foreign key constraint (${col})`;
    }
    if (table === "rooms" && !(Array.isArray(r.points) && r.points.length >= 3)) return "check constraint rooms points";
    if (!session) return "permission denied";
    if (table === "projects" && r.owner_id !== session.user.id) return "new row violates row-level security policy";
    if (table !== "projects" && !ownProject(r.project_id)) return "new row violates row-level security policy";
    if (table === "photos" && !r.floor_id) { r.x = null; r.y = null; }
    if (table === "photos" && !["algemeen", "sloopfase", "ruwbouw", "afbouw"].includes(r.phase)) return "check constraint phase";
    if (table === "photos" && !["detail", "overzicht", "impressie"].includes(r.kind)) return "check constraint kind";
    return null;
  }

  class Query {
    constructor(table) { this.table = table; this.op = "select"; this.filters = []; this.sort = null; this.mode = "many"; }
    select() { return this; }
    insert(v) { this.op = "insert"; this.payload = v; return this; }
    update(v) { this.op = "update"; this.payload = v; return this; }
    upsert(v, o) { this.op = "upsert"; this.payload = v; this.conflict = (o?.onConflict || "id").split(","); return this; }
    delete() { this.op = "delete"; return this; }
    eq(c, v) { this.filters.push((r) => r[c] === v); return this; }
    in(c, vs) { this.filters.push((r) => vs.includes(r[c])); return this; }
    order(c, o = {}) { this.sort = [c, o.ascending !== false]; return this; }
    single() { this.mode = "single"; return this; }
    maybeSingle() { this.mode = "maybe"; return this; }
    then(res, rej) { return delay().then(() => this.exec()).then(res, rej); }
    exec() {
      const t = this.table;
      const match = () => db[t].filter((r) => visible(t, r) && this.filters.every((f) => f(r)));
      let rows;
      if (this.op === "select") rows = match();
      else if (this.op === "insert" || this.op === "upsert") {
        rows = [];
        for (const v of [].concat(this.payload)) {
          let r = this.op === "upsert" ? db[t].find((x) => this.conflict.every((c) => x[c] === v[c])) : null;
          if (r) { const next = { ...r, ...v }; const e = validate(t, next, r); if (e) return { data: null, error: { message: e } }; Object.assign(r, next); }
          else {
            r = { id: uid(), created_at: now(), ...defaults[t](), ...v };
            const e = validate(t, r);
            if (e) return { data: null, error: { message: e } };
            db[t].push(r);
          }
          rows.push(r);
        }
      } else if (this.op === "update") {
        rows = match();
        for (const r of rows) { const next = { ...r, ...this.payload }; const e = validate(t, next, r); if (e) return { data: null, error: { message: e } }; Object.assign(r, next); }
      } else if (this.op === "delete") {
        rows = match();
        for (const r of rows) cascade(t, r);
        db[t] = db[t].filter((r) => !rows.includes(r));
      }
      rows = rows.map((r) => ({ ...r }));
      if (this.sort) { const [c, asc] = this.sort; rows.sort((a, b) => (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * (asc ? 1 : -1)); }
      if (this.mode === "single") return rows.length === 1 ? { data: rows[0], error: null } : { data: null, error: { message: "JSON object requested, multiple (or no) rows returned" } };
      if (this.mode === "maybe") return { data: rows[0] || null, error: null };
      return { data: rows, error: null };
    }
  }

  const signed = (path) => {
    if (!files.has(path)) return null;
    if (!objectUrls.has(path)) objectUrls.set(path, URL.createObjectURL(files.get(path)));
    return objectUrls.get(path);
  };

  function sharedData(token) {
    const project = db.projects.find((p) => p.share_token && p.share_token === token);
    if (!project) return null;
    const strip = ({ project_id, ...r }) => r;
    const of = (t) => db[t].filter((r) => r.project_id === project.id).map(strip);
    return { project: { id: project.id, name: project.name, description: project.description, share_comments: project.share_comments },
      floors: of("floors"), details: of("details"), markers: of("detail_markers"), photos: of("photos"),
      rooms: of("rooms"), layers: of("layers"),
      comments: of("comments").filter((c) => !c.resolved_at) };
  }

  function timelineData(token) {
    const project = db.projects.find((p) => p.timeline_token && p.timeline_token === token);
    if (!project) return null;
    const day = (p) => p.taken_at || p.created_at.slice(0, 10);
    const photos = db.photos.filter((p) => p.project_id === project.id && p.on_timeline)
      .sort((a, b) => day(b).localeCompare(day(a)) || b.created_at.localeCompare(a.created_at))
      .map(({ id, image_path, thumb_path, caption, phase, taken_at, created_at }) => ({ id, image_path, thumb_path, caption, phase, taken_at, created_at }));
    return { project: { name: project.name, description: project.description }, photos };
  }

  window.__SUPABASE_MOCK__ = {
    from: (t) => new Query(t),
    async rpc(name, args) {
      await delay();
      if (name === "get_shared_project") return { data: sharedData(args.p_token), error: null };
      if (name === "get_shared_timeline") return { data: timelineData(args.p_token), error: null };
      if (name === "add_shared_comment") {
        const project = db.projects.find((p) => p.share_token && p.share_token === args.p_token);
        if (!project) return { data: null, error: { message: "Link niet gevonden of ingetrokken" } };
        if (!project.share_comments) return { data: null, error: { message: "Opmerkingen plaatsen staat uit voor dit project" } };
        if (!db.floors.some((f) => f.id === args.p_floor_id && f.project_id === project.id)) return { data: null, error: { message: "Plattegrond niet gevonden" } };
        const body = String(args.p_body || "").trim();
        if (!body || body.length > 2000) return { data: null, error: { message: "Een opmerking moet 1 tot 2000 tekens hebben" } };
        const row = { id: uid(), created_at: now(), project_id: project.id, floor_id: args.p_floor_id, x: args.p_x, y: args.p_y,
          body, author_name: String(args.p_author || "").trim().slice(0, 80) || "Gast", is_guest: true, resolved_at: null };
        db.comments.push(row);
        const { project_id, ...out } = row;
        return { data: out, error: null };
      }
      return { data: null, error: { message: "unknown rpc" } };
    },
    auth: {
      getSession: () => delay({ data: { session }, error: null }),
      onAuthStateChange(cb) { listeners.add(cb); setTimeout(() => cb("INITIAL_SESSION", session), 0); return { data: { subscription: { unsubscribe: () => listeners.delete(cb) } } }; },
      async signInWithPassword({ email, password }) {
        await delay();
        const u = users.get(email);
        if (!u || u.password !== password) return { data: null, error: { message: "Invalid login credentials" } };
        session = { user: { id: u.id, email } };
        emit("SIGNED_IN");
        return { data: { session }, error: null };
      },
      async signUp({ email, password }) {
        await delay();
        if (users.has(email)) return { data: null, error: { message: "User already registered" } };
        users.set(email, { id: uid(), password });
        session = { user: { id: users.get(email).id, email } };
        emit("SIGNED_IN");
        return { data: { session, user: session.user }, error: null };
      },
      async signOut() { await delay(); session = null; emit("SIGNED_OUT"); return { error: null }; },
      resetPasswordForEmail: () => delay({ data: {}, error: null }),
      updateUser: () => delay({ data: {}, error: null }),
    },
    storage: {
      from: () => ({
        async upload(path, blob) {
          await delay();
          if (!session || !ownProject(path.split("/")[0])) return { data: null, error: { message: "new row violates row-level security policy" } };
          if (files.has(path)) return { data: null, error: { message: "The resource already exists" } };
          files.set(path, blob);
          return { data: { path }, error: null };
        },
        async createSignedUrls(paths) {
          await delay();
          return { data: paths.map((p) => ({ path: p, signedUrl: signed(p), error: files.has(p) ? null : "Not found" })), error: null };
        },
        async remove(paths) { await delay(); for (const p of paths) { files.delete(p); } return { data: [], error: null }; },
      }),
    },
    functions: {
      async invoke(name, { body }) {
        await delay();
        if (window.__MOCK_FUNCTION_FAILS__) {
          return { data: null, error: { message: "Edge Function returned a non-2xx status code", context: { status: 500, json: async () => ({ error: "Serverfout", stage: "storage" }) } } };
        }
        if (body.kind === "timeline") {
          const tl = timelineData(body.token);
          if (!tl) return { data: null, error: { message: "404", context: { status: 404, json: async () => ({ error: "Link niet gevonden of ingetrokken" }) } } };
          tl.urls = {};
          for (const p of tl.photos) for (const k of ["image_path", "thumb_path"]) if (p[k]) tl.urls[p[k]] = signed(p[k]);
          return { data: tl, error: null };
        }
        const out = sharedData(body.token);
        if (!out) return { data: null, error: { message: "404", context: { status: 404, json: async () => ({ error: "Link niet gevonden of ingetrokken" }) } } };
        out.urls = {};
        for (const f of out.floors) out.urls[f.image_path] = signed(f.image_path);
        for (const d of out.details) for (const k of ["image_path", "pdf_path"]) if (d[k]) out.urls[d[k]] = signed(d[k]);
        for (const p of out.photos) for (const k of ["image_path", "thumb_path"]) if (p[k]) out.urls[p[k]] = signed(p[k]);
        return { data: out, error: null };
      },
    },
  };
})();
