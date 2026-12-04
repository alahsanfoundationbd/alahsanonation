// Super-admin actions for the "নোটিফিকেশন ও ইমেইল" page:
//   test_rule {rule, followup?} → sends one message of a (saved or unsaved) rule to the admin only
//                                 (followup: the section's "পড়ে নিব" follow-up instead)
//   send_rule_now {rule_id}     → sends that rule's message now to every user who allows it
//   send_announcement_now {id}  → publishes an announcement and sends it now on its channels
//   cancel_announcement {id}    → cancels a scheduled announcement and its waiting messages
//   replan                      → runs the scheduler now (after editing rules)
//   email_stats                 → Gmail sent/failed today and the daily limit
//   test_brain {prayer, stage}  → one sample message of the central brain to the admin only
// Only the super admin may call this function.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { adminClient, corsHeaders, enqueue, env, json, platformSettings } from "../_shared/server.ts";
import { deliverDueJobs } from "../_shared/delivery.ts";
import { enabledChannels } from "../_shared/notifyCore.js";
import { loadAudience, planDueAnnouncements, runScheduler } from "../_shared/scheduler.ts";
import { BD_TZ, basePrayer, dhakaDayBounds, emailLimit, normalizeRule, validateRule } from "../_shared/ruleCore.js";
import { zonedDateString } from "../_shared/prayerCore.js";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const userClient = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ ok: false, error: "লগইন করুন।" }, 401);
  const db = adminClient();
  const { data: isSuper } = await db.rpc("is_super_admin", { _user_id: user.id });
  if (!isSuper) return json({ ok: false, error: "শুধু সুপার অ্যাডমিন এটি করতে পারেন।" }, 403);

  const b = await req.json().catch(() => ({}));
  const now = new Date();
  const today = zonedDateString(now, BD_TZ);
  try {
    switch (b.action) {
      case "test_rule": {
        const errs = validateRule(b.rule || {});
        if (errs.length) return json({ ok: false, error: errs.join("; ") }, 400);
        const rule = normalizeRule({ ...b.rule, id: b.rule?.id || "test" });
        const { data: subs } = await db.from("push_subscriptions").select("id").eq("user_id", user.id).eq("is_active", true).limit(1);
        // No phone with notifications on: the test still lands in the admin's own inbox (bell).
        const channels = [...new Set(rule.channels.flatMap((c) => c === "email" ? (user.email ? ["email"] : []) : [subs?.length ? "push" : "in_app"]))];
        if (!channels.length) return json({ ok: false, error: "আপনার অ্যাকাউন্টে কোনো ইমেইল নেই।" }, 400);
        const minute = Math.floor(now.getTime() / 60000);
        const payload = {
          rule_id: rule.id, rule_snapshot: rule, version: rule.version, prayer: basePrayer(rule.prayer), prayer_key: rule.prayer,
          rule_type: rule.rule_type, date: today, timezone: BD_TZ, prayer_time: new Date(now.getTime() - rule.offset_minutes * 60000).toISOString(),
          minutes: rule.offset_minutes, step: 1, total: rule.repeat_count, location: "", language: "bn", test: true,
          // "পড়ে নিব" follow-up test: uses the section's saved follow-up text.
          ...(b.followup ? { followup: true } : {}),
          ...(rule.adhan_play !== "none" ? { adhan: true, adhan_url: rule.adhan_audio_url || null } : {}),
        };
        await enqueue(db, channels.map((channel) => ({
          user_id: user.id, channel, kind: "rule_test", template_key: "rule", scheduled_at: now.toISOString(), max_attempts: 1,
          idempotency_key: `${user.id}:${channel}:rule_test:${minute}:${crypto.randomUUID()}`, payload,
        })));
        const result = await deliverDueJobs(db, { batch: 20, ahead: 0 });
        return json({ ok: true, channels, result });
      }
      case "test_brain": {
        const prayer = ["fajr", "dhuhr", "asr", "maghrib", "isha"].includes(b.prayer) ? b.prayer : "dhuhr";
        const stage = ["approach", "start", "prepare", "adhan", "remind", "urgent", "jamaat"].includes(b.stage) ? b.stage : "start";
        const kind = b.stage === "ask" ? "brain_ask" : b.stage === "missed" ? "brain_missed" : "brain_step";
        const { data: subs } = await db.from("push_subscriptions").select("id").eq("user_id", user.id).eq("is_active", true).limit(1);
        const minute = Math.floor(now.getTime() / 60000);
        const payload = {
          prayer, date: today, timezone: BD_TZ, stage: kind === "brain_step" ? stage : b.stage, step: 3, total: 15, place: "",
          waqt_at: now.toISOString(), jamaat_at: new Date(now.getTime() + 30 * 60000).toISOString(), language: "bn", test: true,
          ...(stage === "adhan" && kind === "brain_step" ? { adhan: true } : {}),
        };
        await enqueue(db, [subs?.length ? "push" : "in_app"].map((channel) => ({
          user_id: user.id, channel, kind, template_key: kind, scheduled_at: now.toISOString(), max_attempts: 1,
          idempotency_key: `${user.id}:${channel}:brain_test:${minute}:${crypto.randomUUID()}`, payload,
        })));
        const result = await deliverDueJobs(db, { batch: 20, ahead: 0 });
        return json({ ok: true, result });
      }
      case "send_rule_now": {
        const { data: raw } = await db.from("notification_rules").select("*").eq("id", b.rule_id).maybeSingle();
        if (!raw) return json({ ok: false, error: "নিয়মটি পাওয়া যায়নি।" }, 404);
        const rule = normalizeRule(raw);
        const settings = await platformSettings(db);
        const global = settings.notifications_global || {};
        const audience = await loadAudience(db);
        const minute = Math.floor(now.getTime() / 60000);
        const rows: any[] = [];
        for (const u of audience) {
          for (const channel of enabledChannels(u.prefs, global, u).filter((c: string) => rule.channels.includes(c as any))) {
            rows.push({
              user_id: u.id, channel, kind: "rule_manual", template_key: "rule", scheduled_at: now.toISOString(), max_attempts: 4,
              idempotency_key: `${u.id}:${channel}:rule_manual:${rule.id}:${minute}`,
              payload: { rule_id: rule.id, version: rule.version, prayer: basePrayer(rule.prayer), prayer_key: rule.prayer, rule_type: rule.rule_type,
                date: today, timezone: BD_TZ, prayer_time: now.toISOString(), minutes: 0, location: "", language: u.prefs?.language === "en" ? "en" : "bn",
                manual: true, ...(rule.adhan_play !== "none" ? { adhan: true, adhan_url: rule.adhan_audio_url || null } : {}) },
            });
          }
        }
        const queued = await enqueue(db, rows);
        await db.from("admin_audit_logs").insert({ actor_id: user.id, actor_email: user.email, action: "rule.send_now", target_table: "notification_rules", target_id: rule.id, details: { queued } }).then(() => null, () => null);
        return json({ ok: true, queued, users: audience.length });
      }
      case "send_announcement_now": {
        const { data: ann, error } = await db.from("announcements").update({ starts_at: now.toISOString(), is_published: true, notify_users: true, cancelled_at: null, notified_at: null })
          .eq("id", b.id).select("id").maybeSingle();
        if (error || !ann) return json({ ok: false, error: "ঘোষণাটি পাওয়া যায়নি।" }, 404);
        const queued = await planDueAnnouncements(db, now);
        return json({ ok: true, queued });
      }
      case "cancel_announcement": {
        const { error } = await db.from("announcements").update({ cancelled_at: now.toISOString() }).eq("id", b.id);
        if (error) return json({ ok: false, error: error.message }, 500);
        const { data: stopped } = await db.from("notification_jobs").update({ status: "cancelled", last_error: "অ্যাডমিন ঘোষণা বাতিল করেছেন" })
          .in("status", ["pending", "retry"]).eq("kind", "announcement").eq("payload->>announcement_id", b.id).select("id");
        return json({ ok: true, stopped: stopped?.length || 0 });
      }
      case "replan":
        return json(await runScheduler(db, now));
      case "email_stats": {
        const settings = await platformSettings(db);
        const { start } = dhakaDayBounds(now);
        const count = async (status: string) => (await db.from("notification_logs").select("id", { count: "exact", head: true })
          .eq("channel", "email").eq("status", status).gte("created_at", start.toISOString())).count || 0;
        const [sent, failed, skipped] = await Promise.all([count("sent"), count("failed"), count("skipped")]);
        const { count: waiting } = await db.from("notification_jobs").select("id", { count: "exact", head: true }).eq("channel", "email").in("status", ["pending", "retry"]);
        const limit = emailLimit(settings);
        return json({ ok: true, date: zonedDateString(now, BD_TZ), sent, failed, skipped, waiting: waiting || 0, limit, remaining: Math.max(0, limit - sent) });
      }
      default:
        return json({ ok: false, error: "unknown action" }, 400);
    }
  } catch (e) {
    return json({ ok: false, error: String((e as Error).message || e) }, 500);
  }
});
