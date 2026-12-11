// Sends a test notification to the signed-in user on every channel they enabled.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { adminClient, corsHeaders, enqueue, env, json } from "../_shared/server.ts";
import { deliverDueJobs } from "../_shared/delivery.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const authHeader = req.headers.get("Authorization") || "";
  const userClient = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), { global: { headers: { Authorization: authHeader } } });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ error: "unauthorized" }, 401);

  const db = adminClient();
  const { data: prefs } = await db.from("notification_preferences").select("*").eq("user_id", user.id).maybeSingle();
  const [{ count: webDevices }, { count: phones }] = await Promise.all([
    db.from("push_subscriptions").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("is_active", true),
    db.from("native_devices").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("is_active", true).eq("can_notify", true),
  ]);
  const devices = (webDevices || 0) + (phones || 0);
  const channels = ["in_app"];
  if (prefs?.email_enabled && prefs.email_consent_at && user.email_confirmed_at) channels.push("email");
  if (prefs?.push_enabled && prefs.push_consent_at && (devices || 0) > 0) channels.push("push");

  // One test per channel per minute per user (idempotent, also acts as a rate limit).
  const minute = new Date().toISOString().slice(0, 16);
  const lang = prefs?.language === "en" ? "en" : "bn";
  const rows = channels.map((channel) => ({
    user_id: user.id, channel, kind: "test", template_key: "test", scheduled_at: new Date().toISOString(),
    idempotency_key: `${user.id}:${channel}:test:${minute}`, payload: { language: lang }, max_attempts: 1,
  }));
  const inserted = await enqueue(db, rows);
  if (!inserted) return json({ error: "Please wait a minute before sending another test." }, 429);
  const result = await deliverDueJobs(db, { batch: 50, ahead: 0 });
  return json({ ok: true, channels, result });
});
