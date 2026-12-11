// Native Android app (Capacitor): which reminders a phone schedules ahead as local
// notifications, the Android channel each one uses, and the Firebase (FCM) message for
// the rest. Pure functions, shared by the dispatcher, the device-sync function and tests.

/** Event-driven messages: never planned ahead on the phone, always sent by the server. */
export const SERVER_ONLY_KINDS = ["announcement", "test", "rule_test", "rule_manual", "attendance_reply", "prayed_thanks", "welcome", "brain_report"];

/** Android notification channels (ids must match src/native/channels.js). */
export const ANDROID_CHANNELS = {
  adhan: "namaz_adhan",
  reminder: "namaz_reminder",
  announcement: "namaz_announcement",
  general: "namaz_general",
};

/** A queued push job the phone may schedule itself (time-planned prayer/jamaat/reminder messages). */
export function isLocalKind(job) {
  if (!job || job.channel !== "push") return false;
  if (SERVER_ONLY_KINDS.includes(job.kind)) return false;
  if (job.payload?.test) return false;
  return true;
}

/** True when this phone already holds the job as a local notification. */
export function coveredLocally(job, device, coverage) {
  if (!isLocalKind(job) || !device?.id || !device.can_notify) return false;
  return Boolean(coverage && coverage.has(`${device.id}|${job.id}`));
}

/** Android channel for a job and its rendered push payload. */
export function androidChannel(job, payload = {}) {
  if (payload.adhan || job?.payload?.adhan) return ANDROID_CHANNELS.adhan;
  if (job?.kind === "announcement") return ANDROID_CHANNELS.announcement;
  if (["brain_report", "welcome", "prayed_thanks", "attendance_reply", "test"].includes(job?.kind)) return ANDROID_CHANNELS.general;
  return ANDROID_CHANNELS.reminder;
}

const clean = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** Body text with the "৩/৫" step marker, so repeated reminders don't look like duplicates. */
export function nativeBody(payload = {}) {
  const body = clean(payload.body, 900);
  return payload.step ? `${body} (${payload.step})` : body;
}

/** In-app path for a portal link (absolute links to the portal become relative). */
export function appPath(url, siteUrl = "") {
  const u = String(url || "");
  if (!u) return "/namaz";
  if (u.startsWith("/") && !u.startsWith("//")) return u;
  const base = String(siteUrl || "").replace(/\/$/, "");
  if (base && u.startsWith(`${base}/`)) return u.slice(base.length);
  return /^https:\/\//i.test(u) ? u : "/namaz";
}

/** What the phone needs to schedule one job as a local notification. */
export function localItem(job, payload = {}, siteUrl = "") {
  return {
    job_id: job.id,
    at: new Date(job.scheduled_at).toISOString(),
    kind: job.kind,
    title: clean(payload.title, 200) || "আল-আহসান নামাজ",
    body: nativeBody(payload),
    url: appPath(payload.url, siteUrl),
    channel: androidChannel(job, payload),
    adhan: Boolean(payload.adhan),
    important: Boolean(payload.requireInteraction || payload.important),
    group: job.payload?.prayer ? `${job.payload.date || ""}:${job.payload.prayer}` : job.kind,
  };
}

/** FCM HTTP v1 message for one phone. Data values must be strings. */
export function fcmMessage(token, job, payload = {}, siteUrl = "") {
  const item = localItem(job, payload, siteUrl);
  return {
    message: {
      token,
      data: { job_id: String(job.id || ""), kind: String(job.kind || ""), url: item.url, channel: item.channel, adhan: item.adhan ? "1" : "0" },
      android: {
        priority: "HIGH",
        ttl: "1800s",
        notification: {
          title: item.title,
          body: item.body,
          channel_id: item.channel,
          tag: String(job.id || payload.tag || ""),
          icon: "ic_stat_namaz",
          color: "#1E5FAF",
          sound: item.adhan ? "adhan" : "default",
          notification_priority: item.important ? "PRIORITY_MAX" : "PRIORITY_HIGH",
          visibility: "PUBLIC",
          default_vibrate_timings: true,
        },
      },
    },
  };
}

/** FCM errors that mean the token is gone for good. */
export function fcmTokenGone(status, body) {
  const code = body?.error?.details?.find?.((d) => d?.errorCode)?.errorCode || body?.error?.status || "";
  return status === 404 || code === "UNREGISTERED" || (status === 400 && /registration token/i.test(String(body?.error?.message || "")));
}
