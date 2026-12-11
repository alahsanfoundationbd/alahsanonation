// Android notification channels, local-notification ids and the plan that turns the
// server's queued reminders (plus an offline adhan fallback) into local notifications.
// Pure functions: unit-tested in __tests__/channels.test.js.

export const CHANNELS = [
  { id: "namaz_adhan", name: "আজান", description: "ওয়াক্ত শুরু হলে আজানের ধ্বনি", importance: 5, sound: "adhan.mp3", vibration: true, visibility: 1, lights: true, lightColor: "#1E5FAF" },
  { id: "namaz_reminder", name: "নামাজ ও জামাতের রিমাইন্ডার", description: "ওয়াক্ত থেকে জামাত পর্যন্ত ধাপে ধাপে রিমাইন্ডার", importance: 5, vibration: true, visibility: 1 },
  { id: "namaz_announcement", name: "ঘোষণা", description: "অ্যাডমিনের ঘোষণা ও বার্তা", importance: 4, vibration: true, visibility: 1 },
  { id: "namaz_general", name: "সাধারণ", description: "রিপোর্ট ও অন্যান্য বার্তা", importance: 3, vibration: false, visibility: 1 },
];
export const CHANNEL_IDS = CHANNELS.map((c) => c.id);

/** Stable positive 31-bit id for a key (Android notification ids are Java ints). */
export function localIdFor(key) {
  let h = 0x811c9dc5;
  const s = String(key);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  const id = (h >>> 1) & 0x7fffffff;
  return id === 0 ? 1 : id;
}

/** Android keeps at most 500 alarms per app; stay well below. */
export const MAX_LOCAL = 120;
/** Reminders closer than this are left to the server (the dispatcher may already hold them). */
export const MIN_LEAD_MS = 45 * 1000;

const VIBRATE = { namaz_adhan: [0, 800, 300, 800, 300, 1200], namaz_reminder: [0, 300, 150, 300, 150, 600] };

/** One server item (device-sync) → a Capacitor LocalNotifications schedule entry. */
export function toLocalNotification(item) {
  return {
    id: localIdFor(`job:${item.job_id}`),
    title: item.title,
    body: item.body,
    largeBody: item.body,
    schedule: { at: new Date(item.at), allowWhileIdle: true },
    channelId: item.channel || "namaz_reminder",
    smallIcon: "ic_stat_namaz",
    iconColor: "#1E5FAF",
    group: item.group || undefined,
    autoCancel: true,
    ongoing: false,
    extra: { source: "server", job_id: item.job_id, url: item.url || "/namaz", kind: item.kind, vibrate: VIBRATE[item.channel] || null },
  };
}

/** Offline fallback: the adhan at waqt start from the phone's own prayer engine. */
export function fallbackNotification({ date, prayer, at, title, body }) {
  return {
    id: localIdFor(`fb:${date}:${prayer}`),
    title, body, largeBody: body,
    schedule: { at: new Date(at), allowWhileIdle: true },
    channelId: "namaz_adhan", smallIcon: "ic_stat_namaz", iconColor: "#1E5FAF", autoCancel: true,
    extra: { source: "fallback", url: `/namaz?adhan=${prayer}`, kind: "fallback_adhan", date, prayer },
  };
}

/**
 * What to schedule now.
 * - server items: future (beyond MIN_LEAD_MS), de-duplicated by job
 * - fallback adhans: only after the server's horizon (`until`) and only if the server says
 *   this user wants prayer reminders, so the phone never rings twice for one waqt
 */
export function planLocal({ items = [], until = null, fallback = [], allowFallback = false, now = Date.now() }) {
  const seen = new Set();
  const out = [];
  for (const it of [...items].sort((a, b) => new Date(a.at) - new Date(b.at))) {
    const t = new Date(it.at).getTime();
    if (!it.job_id || seen.has(it.job_id) || !(t - now > MIN_LEAD_MS)) continue;
    seen.add(it.job_id);
    out.push(toLocalNotification(it));
  }
  if (allowFallback) {
    const horizon = until ? new Date(until).getTime() : now;
    for (const f of fallback) {
      const t = new Date(f.at).getTime();
      if (t > horizon && t - now > MIN_LEAD_MS) out.push(fallbackNotification(f));
    }
  }
  out.sort((a, b) => a.schedule.at - b.schedule.at);
  return out.slice(0, MAX_LOCAL);
}

/** Which pending notifications to cancel and which to add (only ours: source server/fallback). */
export function diffPending(pending = [], wanted = []) {
  const wantedById = new Map(wanted.map((n) => [n.id, n]));
  const same = (p, n) => p.title === n.title && p.body === n.body
    && Math.abs(new Date(p.schedule?.at || 0).getTime() - new Date(n.schedule.at).getTime()) < 1000;
  const ours = pending.filter((p) => ["server", "fallback"].includes(p?.extra?.source));
  const keep = new Set();
  const cancel = [];
  for (const p of ours) {
    const n = wantedById.get(p.id);
    if (n && same(p, n)) keep.add(p.id); else cancel.push({ id: p.id });
  }
  const add = wanted.filter((n) => !keep.has(n.id));
  return { cancel, add };
}
