// Edge Function "shared-project": geeft een project alleen-lezen terug op basis van een deeltoken.
// Deploy met JWT-verificatie UIT (de functie controleert zelf het token):
//   supabase functions deploy shared-project --no-verify-jwt
import { createClient } from "jsr:@supabase/supabase-js@2";

const BUCKET = "project-files";
const URL_TTL = 60 * 60 * 6; // 6 uur
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let token = "";
  try {
    token = String((await req.json())?.token ?? "");
  } catch {
    return json({ error: "Ongeldig verzoek" }, 400);
  }
  if (!UUID.test(token)) return json({ error: "Link niet gevonden" }, 404);

  const db = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

  const { data: project, error } = await db
    .from("projects")
    .select("id, name, description")
    .eq("share_token", token)
    .maybeSingle();
  if (error) { console.error("projects:", error); return json({ error: "Serverfout", code: error.code }, 500); }
  if (!project) return json({ error: "Link niet gevonden of ingetrokken" }, 404);

  const [floors, details, markers, photos] = await Promise.all([
    db.from("floors").select("id, name, sort_order, image_path, width, height").eq("project_id", project.id),
    db.from("details").select("id, number, title, description, image_path, pdf_path").eq("project_id", project.id),
    db.from("detail_markers").select("id, detail_id, floor_id, x, y").eq("project_id", project.id),
    db.from("photos")
      .select("id, image_path, thumb_path, caption, phase, kind, detail_id, floor_id, x, y, taken_at, created_at")
      .eq("project_id", project.id),
  ]);
  for (const r of [floors, details, markers, photos]) {
    if (r.error) { console.error(r.error); return json({ error: "Serverfout", code: r.error.code }, 500); }
  }

  const paths = new Set<string>();
  for (const f of floors.data!) paths.add(f.image_path);
  for (const d of details.data!) { if (d.image_path) paths.add(d.image_path); if (d.pdf_path) paths.add(d.pdf_path); }
  for (const p of photos.data!) { paths.add(p.image_path); if (p.thumb_path) paths.add(p.thumb_path); }

  const urls: Record<string, string> = {};
  if (paths.size) {
    const { data: signed, error: signError } = await db.storage.from(BUCKET).createSignedUrls([...paths], URL_TTL);
    if (signError) { console.error("storage:", signError); return json({ error: "Serverfout", code: "storage" }, 500); }
    for (const s of signed ?? []) if (s.signedUrl && s.path) urls[s.path] = s.signedUrl;
  }

  return json({
    project,
    floors: floors.data,
    details: details.data,
    markers: markers.data,
    photos: photos.data,
    urls,
  });
});
