// Alle communicatie met Supabase zit in dit bestand.
import { sb } from "./supabase.js";

export const BUCKET = "project-files";
const URL_TTL = 3600; // seconden

function check({ data, error }) {
  if (error) throw new Error(translate(error.message || String(error)));
  return data;
}

function translate(msg) {
  const map = [
    [/Invalid login credentials/i, "Onjuist e-mailadres of wachtwoord."],
    [/Email not confirmed/i, "Je e-mailadres is nog niet bevestigd. Kijk in je mail."],
    [/User already registered/i, "Er bestaat al een account met dit e-mailadres."],
    [/Password should be at least (\d+)/i, (m) => `Het wachtwoord moet minstens ${m[1]} tekens hebben.`],
    [/Signups not allowed/i, "Nieuwe accounts aanmaken staat uit."],
    [/row-level security/i, "Geen toegang (beveiliging)."],
    [/exceeded the maximum allowed size|Payload too large/i, "Het bestand is te groot (max. 50 MB)."],
    [/Failed to fetch|NetworkError/i, "Geen verbinding met de server."],
  ];
  for (const [re, out] of map) {
    const m = msg.match(re);
    if (m) return typeof out === "function" ? out(m) : out;
  }
  return msg;
}

export function appUrl() {
  return location.origin + location.pathname;
}

// --- Inloggen ---------------------------------------------------------------

export const auth = {
  async session() { return check(await sb.auth.getSession()).session; },
  onChange(cb) { return sb.auth.onAuthStateChange((event, session) => setTimeout(() => cb(event, session), 0)); },
  async signIn(email, password) { check(await sb.auth.signInWithPassword({ email, password })); },
  async signUp(email, password) {
    return check(await sb.auth.signUp({ email, password, options: { emailRedirectTo: appUrl() } }));
  },
  async signOut() { check(await sb.auth.signOut()); },
  async resetPassword(email) { check(await sb.auth.resetPasswordForEmail(email, { redirectTo: appUrl() })); },
  async updatePassword(password) { check(await sb.auth.updateUser({ password })); },
};

// --- Bestanden --------------------------------------------------------------

const urlCache = new Map(); // pad -> { url, exp }

export async function signUrls(paths) {
  const now = Date.now();
  const unique = [...new Set(paths.filter(Boolean))];
  const need = unique.filter((p) => !(urlCache.get(p)?.exp > now + 5 * 60 * 1000));
  for (let i = 0; i < need.length; i += 200) {
    const chunk = need.slice(i, i + 200);
    const data = check(await sb.storage.from(BUCKET).createSignedUrls(chunk, URL_TTL));
    for (const s of data || []) {
      if (s.signedUrl && s.path) urlCache.set(s.path, { url: s.signedUrl, exp: now + URL_TTL * 1000 });
    }
  }
  const out = {};
  for (const p of unique) if (urlCache.has(p)) out[p] = urlCache.get(p).url;
  return out;
}

function newPath(projectId, folder, ext) {
  return `${projectId}/${folder}/${crypto.randomUUID()}.${ext}`;
}

const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "application/pdf": "pdf" };

async function upload(projectId, folder, blob) {
  const ext = EXT[blob.type];
  if (!ext) throw new Error("Bestandstype niet ondersteund: " + (blob.type || "onbekend"));
  const path = newPath(projectId, folder, ext);
  check(await sb.storage.from(BUCKET).upload(path, blob, { contentType: blob.type, upsert: false }));
  return path;
}

async function removeFiles(paths) {
  const list = [...new Set(paths.filter(Boolean))];
  for (let i = 0; i < list.length; i += 100) {
    const { error } = await sb.storage.from(BUCKET).remove(list.slice(i, i + 100));
    if (error) console.warn("Bestanden niet verwijderd:", error.message);
  }
  for (const p of list) urlCache.delete(p);
}

/** Voer een database-actie uit na een upload; mislukt die, dan wordt de upload opgeruimd. */
async function withUploads(paths, fn) {
  try {
    return await fn();
  } catch (err) {
    await removeFiles(paths);
    throw err;
  }
}

// --- Projecten --------------------------------------------------------------

export async function listProjects() {
  const [projects, comments] = await Promise.all([
    sb.from("projects").select("*").order("created_at", { ascending: false }).then(check),
    sb.from("comments").select("project_id, resolved_at").then(check),
  ]);
  const open = {};
  for (const c of comments) if (!c.resolved_at) open[c.project_id] = (open[c.project_id] || 0) + 1;
  return projects.map((p) => ({ ...p, open_comments: open[p.id] || 0 }));
}

export async function createProject({ name, description }) {
  return check(await sb.from("projects").insert({ name, description }).select().single());
}

export async function updateProject(id, fields) {
  return check(await sb.from("projects").update(fields).eq("id", id).select().single());
}

export async function deleteProject(bundle) {
  // Eerst de bestanden: na het verwijderen van het project geeft de beveiliging geen toegang meer.
  await removeFiles(bundlePaths(bundle));
  check(await sb.from("projects").delete().eq("id", bundle.project.id));
}

export async function setTimelineToken(projectId, token) {
  return check(await sb.from("projects").update({ timeline_token: token }).eq("id", projectId).select().single());
}

export async function setShareToken(projectId, token) {
  return updateProject(projectId, { share_token: token });
}

function bundlePaths(b) {
  return [
    ...b.floors.map((f) => f.image_path),
    ...b.details.flatMap((d) => [d.image_path, d.pdf_path]),
    ...b.photos.flatMap((p) => [p.image_path, p.thumb_path]),
  ];
}

export async function loadProject(id) {
  const [project, floors, details, markers, photos, comments, rooms, layers] = await Promise.all([
    sb.from("projects").select("*").eq("id", id).maybeSingle().then(check),
    sb.from("floors").select("*").eq("project_id", id).then(check),
    sb.from("details").select("*").eq("project_id", id).then(check),
    sb.from("detail_markers").select("*").eq("project_id", id).then(check),
    sb.from("photos").select("*").eq("project_id", id).then(check),
    sb.from("comments").select("*").eq("project_id", id).then(check),
    sb.from("rooms").select("*").eq("project_id", id).then(check),
    sb.from("layers").select("*").eq("project_id", id).then(check),
  ]);
  if (!project) throw new Error("Project niet gevonden.");
  const bundle = { project, floors, details, markers, photos, comments, rooms, layers };
  bundle.urls = await signUrls(bundlePaths(bundle));
  return bundle;
}

export async function loadShared(token) {
  const { data, error } = await sb.functions.invoke("shared-project", { body: { token } });
  if (!error && data && !data.error) return { comments: [], rooms: [], layers: [], ...data };

  let info = data;
  try { info = info || (await error?.context?.json?.()); } catch { /* geen JSON */ }
  const status = error?.context?.status;
  if (status === 404 || /niet gevonden/i.test(info?.error || "")) {
    throw new Error(info?.error || "Deze link bestaat niet (meer).");
  }
  console.warn("Deellink-functie mislukt:", status, info || error);

  // Terugval: gegevens rechtstreeks uit de database (zonder afbeeldingen).
  const rpc = await sb.rpc("get_shared_project", { p_token: token });
  if (rpc.error) throw new Error("De deellink kon niet worden geladen. Probeer het later opnieuw.");
  if (!rpc.data) throw new Error("Link niet gevonden of ingetrokken");
  return { comments: [], rooms: [], layers: [], ...rpc.data, urls: {}, imagesUnavailable: true };
}

/** Tijdlijn via de tijdlijnlink: projectnaam en de foto's die op de tijdlijn staan. */
export async function loadTimeline(token) {
  const { data, error } = await sb.functions.invoke("shared-project", { body: { token, kind: "timeline" } });
  if (!error && data && !data.error) return { photos: [], ...data };

  let info = data;
  try { info = info || (await error?.context?.json?.()); } catch { /* geen JSON */ }
  const status = error?.context?.status;
  if (status === 404 || /niet gevonden/i.test(info?.error || "")) {
    throw new Error("Deze tijdlijn bestaat niet (meer). Vraag de eigenaar om een nieuwe link.");
  }
  console.warn("Tijdlijn-functie mislukt:", status, info || error);
  const rpc = await sb.rpc("get_shared_timeline", { p_token: token });
  if (rpc.error) throw new Error("De tijdlijn kon niet worden geladen. Probeer het later opnieuw.");
  if (!rpc.data) throw new Error("Deze tijdlijn bestaat niet (meer). Vraag de eigenaar om een nieuwe link.");
  return { photos: [], ...rpc.data, urls: {}, imagesUnavailable: true };
}

// --- Plattegronden ----------------------------------------------------------

export async function createFloor(projectId, { name, sort_order }, image) {
  const path = await upload(projectId, "floors", image.blob);
  return withUploads([path], async () => check(await sb.from("floors")
    .insert({ project_id: projectId, name, sort_order, image_path: path, width: image.width, height: image.height })
    .select().single()));
}

export async function updateFloor(floor, fields, image) {
  let path;
  if (image) {
    path = await upload(floor.project_id, "floors", image.blob);
    fields = { ...fields, image_path: path, width: image.width, height: image.height };
  }
  const row = await withUploads(path ? [path] : [], async () =>
    check(await sb.from("floors").update(fields).eq("id", floor.id).select().single()));
  if (image) await removeFiles([floor.image_path]);
  return row;
}

export async function deleteFloor(floor) {
  check(await sb.from("floors").delete().eq("id", floor.id));
  await removeFiles([floor.image_path]);
}

// --- Details ----------------------------------------------------------------

/** files: { image: {blob}, pdf: Blob|null } of undefined (bestanden niet wijzigen) */
export async function createDetail(projectId, fields, files) {
  const image_path = files?.image ? await upload(projectId, "details", files.image.blob) : null;
  const pdf_path = files?.pdf ? await upload(projectId, "details", files.pdf) : null;
  return withUploads([image_path, pdf_path], async () => check(await sb.from("details")
    .insert({ project_id: projectId, ...fields, image_path, pdf_path }).select().single()));
}

export async function updateDetail(detail, fields, files) {
  const uploaded = [];
  if (files) {
    const image_path = files.image ? await upload(detail.project_id, "details", files.image.blob) : null;
    uploaded.push(image_path);
    const pdf_path = files.pdf ? await upload(detail.project_id, "details", files.pdf) : null;
    uploaded.push(pdf_path);
    fields = { ...fields, image_path, pdf_path };
  }
  const row = await withUploads(uploaded, async () =>
    check(await sb.from("details").update(fields).eq("id", detail.id).select().single()));
  if (files) await removeFiles([detail.image_path, detail.pdf_path]);
  return row;
}

export async function deleteDetail(detail) {
  check(await sb.from("details").delete().eq("id", detail.id));
  await removeFiles([detail.image_path, detail.pdf_path]);
}

export async function setMarker(projectId, detailId, floorId, x, y, extra = {}) {
  return check(await sb.from("detail_markers")
    .upsert({ project_id: projectId, detail_id: detailId, floor_id: floorId, x, y, ...extra }, { onConflict: "detail_id,floor_id" })
    .select().single());
}

export async function updateMarker(id, fields) {
  return check(await sb.from("detail_markers").update(fields).eq("id", id).select().single());
}

export async function deleteMarker(id) {
  check(await sb.from("detail_markers").delete().eq("id", id));
}

// --- Foto's -----------------------------------------------------------------

export async function createPhoto(projectId, fields, image, thumb) {
  const image_path = await upload(projectId, "photos", image);
  const thumb_path = thumb ? await upload(projectId, "photos", thumb).catch(() => null) : null;
  return withUploads([image_path, thumb_path], async () => check(await sb.from("photos")
    .insert({ project_id: projectId, ...fields, image_path, thumb_path }).select().single()));
}

export async function updatePhoto(id, fields) {
  return check(await sb.from("photos").update(fields).eq("id", id).select().single());
}

export async function deletePhoto(photo) {
  check(await sb.from("photos").delete().eq("id", photo.id));
  await removeFiles([photo.image_path, photo.thumb_path]);
}

// --- Opmerkingen ------------------------------------------------------------

/** Gast (met deeltoken) of eigenaar (zonder token) plaatst een opmerking op een plattegrond. */
export async function addComment({ token, projectId, floorId, x, y, body, author }) {
  if (token) {
    return check(await sb.rpc("add_shared_comment", {
      p_token: token, p_floor_id: floorId, p_x: x, p_y: y, p_body: body, p_author: author,
    }));
  }
  return check(await sb.from("comments")
    .insert({ project_id: projectId, floor_id: floorId, x, y, body, author_name: author || "Eigenaar", is_guest: false })
    .select().single());
}

export async function setCommentResolved(id, resolved) {
  return check(await sb.from("comments").update({ resolved_at: resolved ? new Date().toISOString() : null })
    .eq("id", id).select().single());
}

export async function moveComment(id, x, y) {
  return check(await sb.from("comments").update({ x, y }).eq("id", id).select().single());
}

export async function deleteComment(id) {
  check(await sb.from("comments").delete().eq("id", id));
}

// --- Ruimtes ----------------------------------------------------------------

export async function createRoom(projectId, floorId, { name, points }) {
  return check(await sb.from("rooms").insert({ project_id: projectId, floor_id: floorId, name, points }).select().single());
}

export async function updateRoom(id, fields) {
  return check(await sb.from("rooms").update(fields).eq("id", id).select().single());
}

export async function deleteRoom(id) {
  check(await sb.from("rooms").delete().eq("id", id));
}

// --- Lagen ------------------------------------------------------------------

export async function createLayers(projectId, rows) {
  return check(await sb.from("layers").insert(rows.map((r) => ({ project_id: projectId, ...r }))).select());
}

export async function updateLayer(id, fields) {
  return check(await sb.from("layers").update(fields).eq("id", id).select().single());
}

export async function deleteLayer(id) {
  check(await sb.from("layers").delete().eq("id", id));
}
