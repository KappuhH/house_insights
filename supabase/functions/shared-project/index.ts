// Edge Function "shared-project": geeft een gedeeld project alleen-lezen terug, met tijdelijke
// links naar de afbeeldingen en PDF's.
//
// Deploy met JWT-verificatie UIT (de functie controleert zelf het deeltoken):
//   supabase functions deploy shared-project --no-verify-jwt
//
// 1. De projectgegevens komen uit de databasefunctie public.get_shared_project(token),
//    die alleen iets teruggeeft als het token klopt. Met { kind: "timeline" } wordt de
//    tijdlijnlink gebruikt: public.get_shared_timeline(token), alleen de tijdlijnfoto's.
// 2. Met de geheime sleutel van het project (automatisch beschikbaar in Edge Functions)
//    worden tijdelijke links naar de bestanden in de privé bucket gemaakt.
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

function fail(stage: string, err: unknown, status = 500) {
  const detail = err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err);
  console.error(`[shared-project] ${stage}:`, err);
  return json({ error: "Serverfout", stage, detail }, status);
}

/** Geheime sleutel: nieuwe sb_secret_-sleutel als die er is, anders de service_role-sleutel. */
function secretKey(): string {
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const keys = JSON.parse(raw);
      const key = keys.default ?? Object.values(keys)[0];
      if (key) return String(key);
    } catch { /* geen geldige JSON */ }
  }
  return Deno.env.get("SUPABASE_SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let token = "";
  let kind = "project";
  try {
    const body = await req.json();
    token = String(body?.token ?? "");
    if (body?.kind === "timeline") kind = "timeline";
  } catch {
    return json({ error: "Ongeldig verzoek" }, 400);
  }
  if (!UUID.test(token)) return json({ error: "Link niet gevonden" }, 404);

  const url = Deno.env.get("SUPABASE_URL");
  const key = secretKey();
  if (!url || !key) return fail("config", "SUPABASE_URL of geheime sleutel ontbreekt");

  let admin;
  try {
    admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  } catch (err) {
    return fail("client", err);
  }

  const rpcName = kind === "timeline" ? "get_shared_timeline" : "get_shared_project";
  const { data, error } = await admin.rpc(rpcName, { p_token: token });
  if (error) return fail("database", error);
  if (!data) return json({ error: "Link niet gevonden of ingetrokken" }, 404);

  const paths = new Set<string>();
  for (const f of data.floors ?? []) if (f.image_path) paths.add(f.image_path);
  for (const d of data.details ?? []) { if (d.image_path) paths.add(d.image_path); if (d.pdf_path) paths.add(d.pdf_path); }
  for (const p of data.photos ?? []) { if (p.image_path) paths.add(p.image_path); if (p.thumb_path) paths.add(p.thumb_path); }

  const urls: Record<string, string> = {};
  if (paths.size) {
    const { data: signed, error: signError } = await admin.storage.from(BUCKET).createSignedUrls([...paths], URL_TTL);
    if (signError) return fail("storage", signError);
    for (const s of signed ?? []) if (s.signedUrl && s.path) urls[s.path] = s.signedUrl;
  }

  return json({ ...data, urls });
});
