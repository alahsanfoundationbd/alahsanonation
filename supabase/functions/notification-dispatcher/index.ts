// Delivers notification jobs on time. Supabase Cron starts one worker per
// shard every 10 seconds (see namaz_configure_dispatchers). Each worker claims
// the jobs of its share of users that are due within the next 12 seconds,
// waits for each job's exact second and sends them in parallel, so a message
// planned for 13:15:00 leaves at 13:15:00 instead of "some time that minute".
// Shard 0 also queues scheduled announcements whose time has come.
import { adminClient, corsHeaders, healthLog, isCronAuthorized, json } from "../_shared/server.ts";
import { deliverDueJobs } from "../_shared/delivery.ts";
import { planDueAnnouncements } from "../_shared/scheduler.ts";

const AHEAD_SECONDS = 12;
const RUN_SECONDS = 9;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (!isCronAuthorized(req)) return json({ error: "unauthorized" }, 401);
  const body = await req.json().catch(() => ({}));
  const shards = Math.min(16, Math.max(1, Number(body?.shards) || 1));
  const shard = Math.min(shards - 1, Math.max(0, Number(body?.shard) || 0));
  const db = adminClient();
  try {
    const total = { processed: 0, sent: 0, failed: 0, skipped: 0, retry: 0 } as Record<string, number>;
    if (shard === 0) {
      try {
        total.announcements = await planDueAnnouncements(db);
      } catch (e) {
        await healthLog(db, "dispatcher", "warning", `announcements: ${String((e as Error).message || e)}`);
      }
    }
    // Keep claiming while there is work; the next worker starts 10 seconds later.
    const started = Date.now();
    do {
      const r = await deliverDueJobs(db, { batch: 500, ahead: AHEAD_SECONDS, shard, shards });
      for (const k of Object.keys(r)) total[k] = (total[k] || 0) + (r as any)[k];
      if (r.processed < 500) break;
    } while (Date.now() - started < RUN_SECONDS * 1000);
    if (total.processed) await healthLog(db, "dispatcher", "ok", `shard ${shard + 1}/${shards}: processed ${total.processed}`, { ...total, shard, shards });
    return json({ ok: true, shard, shards, ...total });
  } catch (e) {
    await healthLog(db, "dispatcher", "error", String((e as Error).message || e), { shard, shards });
    return json({ ok: false, error: String((e as Error).message || e) }, 500);
  }
});
