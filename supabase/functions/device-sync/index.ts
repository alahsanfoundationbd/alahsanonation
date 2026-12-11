// Android app ⇄ server: the phone pulls the next hours of its own queued push reminders,
// rendered exactly as the dispatcher would send them, schedules them as local notifications
// and confirms. Confirmed jobs are not sent to that phone again through Firebase.
//
// POST { action: "plan", install_id }              → { items, until, fallback }
// POST { action: "confirm", install_id, job_ids }  → { ok, covered }
// Signed-in users only (verify_jwt); a phone can only read/confirm its own user's jobs.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { adminClient, corsHeaders, env, json, platformSettings } from "../_shared/server.ts";
import { deliverDueJobs } from "../_shared/delivery.ts";
import { isLocalKind, localItem } from "../_shared/nativeCore.js";

const MAX_ITEMS = 120;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const userClient = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ error: "unauthorized" }, 401);

  let body: any = {};
  try { body = await req.json(); } catch { return json({ error: "invalid body" }, 400); }
  const installId = String(body.install_id || "");
  if (installId.length < 16 || installId.length > 100) return json({ error: "invalid install_id" }, 400);

  const db = adminClient();
  const { data: device } = await db.from("native_devices").select("*").eq("install_id", installId).eq("user_id", user.id).eq("is_active", true).maybeSingle();
  if (!device) return json({ error: "device not registered" }, 404);
  await db.from("native_devices").update({ last_seen_at: new Date().toISOString() }).eq("id", device.id);

  if (body.action === "confirm") {
    const ids = (Array.isArray(body.job_ids) ? body.job_ids : []).map(String).filter((x: string) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, MAX_ITEMS);
    // Only this user's future, still-queued push jobs can be marked as held by the phone.
    const { data: own } = ids.length
      ? await db.from("notification_jobs").select("id,scheduled_at,kind,channel,payload").in("id", ids).eq("user_id", user.id).eq("channel", "push").in("status", ["pending", "retry"])
      : { data: [] as any[] };
    const rows = (own || []).filter(isLocalKind).map((j: any) => ({ device_id: device.id, job_id: j.id, scheduled_at: j.scheduled_at, synced_at: new Date().toISOString() }));
    // Jobs the phone no longer holds go back to Firebase.
    const keep = rows.map((r) => r.job_id);
    let del = db.from("native_device_jobs").delete().eq("device_id", device.id);
    if (keep.length) del = del.not("job_id", "in", `(${keep.join(",")})`);
    await del;
    if (rows.length) await db.from("native_device_jobs").upsert(rows, { onConflict: "device_id,job_id" });
    await db.from("native_devices").update({ local_synced_at: new Date().toISOString(), can_notify: true }).eq("id", device.id);
    return json({ ok: true, covered: rows.length });
  }

  if (body.action !== "plan") return json({ error: "unknown action" }, 400);

  const settings = await platformSettings(db);
  const global = settings.notifications_global || {};
  const lookahead = Number(settings.scheduler?.lookahead_hours ?? 6);
  const now = new Date();
  // The scheduler runs every 10 minutes and plans `lookahead` hours ahead; everything up to
  // `until` is certainly planned already. After it, the phone may add its own adhan fallback.
  const until = new Date(now.getTime() + Math.max(0.5, lookahead - 0.5) * 3600_000);

  const { data: prefs } = await db.from("notification_preferences").select("push_enabled,push_consent_at,admin_paused").eq("user_id", user.id).maybeSingle();
  const wantsPush = Boolean(prefs?.push_enabled && prefs?.push_consent_at && !prefs?.admin_paused && !global.paused && global.push !== false);

  const { data: jobs, error } = await db.from("notification_jobs").select("*")
    .eq("user_id", user.id).eq("channel", "push").in("status", ["pending", "retry"])
    .gte("scheduled_at", new Date(now.getTime() + 30_000).toISOString())
    .lte("scheduled_at", new Date(now.getTime() + lookahead * 3600_000).toISOString())
    .order("scheduled_at").limit(MAX_ITEMS);
  if (error) return json({ error: error.message }, 500);
  const local = (jobs || []).filter(isLocalKind);
  if (!wantsPush || !local.length) return json({ items: [], until: until.toISOString(), fallback: wantsPush });

  // Same checks and text as the dispatcher, without sending or changing anything.
  const result: any = await deliverDueJobs(db, { jobs: local, preview: true, concurrency: 10 });
  const siteUrl = (Deno.env.get("SITE_URL") || "").replace(/\/$/, "");
  const items = (result.previews || [])
    .filter((p: any) => p.status === "sent" && p.payload)
    .map((p: any) => localItem(p.job, p.payload, siteUrl));
  return json({ items, until: until.toISOString(), fallback: wantsPush });
});
