// Native notifications for the Android app.
//
// One source of time: the server's scheduler (same prayer engine as the website) queues every
// reminder. The phone pulls the next hours of its own push reminders (device-sync), schedules
// them as local notifications (they ring offline, in Doze, with the app closed) and confirms;
// the dispatcher then skips Firebase for those, so nothing arrives twice. Announcements and
// other server messages come through Firebase Cloud Messaging. Beyond the server's horizon
// the phone adds a waqt-start adhan from its own copy of the prayer engine (offline fallback).
import { LocalNotifications } from "@capacitor/local-notifications";
import { PushNotifications } from "@capacitor/push-notifications";
import { CHANNELS, diffPending, planLocal } from "./channels";
import { nativeInfo } from "./bridge";
import { isNativeApp, toAppPath } from "./platform";

const INSTALL_KEY = "namaz-native-install-v1";
const FCM_KEY = "namaz-native-fcm-v1";
const STATE_KEY = "namaz-native-local-v1";

const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* ignore */ } },
};

/** Random id for this installation (the device row key; survives logins, reset on reinstall). */
export function installId() {
  let id = store.get(INSTALL_KEY);
  if (!id) {
    id = (globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`);
    store.set(INSTALL_KEY, id);
  }
  return id;
}

/** Last local schedule summary (used by the in-app alert to avoid playing the adhan twice). */
export function localState() {
  try { return JSON.parse(store.get(STATE_KEY)) || null; } catch { return null; }
}
/** The phone itself rings the adhan for this user (channel sound), so the page must not play it again. */
export const nativeRingsAdhan = () => isNativeApp() && Boolean(localState()?.adhan);

let channelsReady = null;
export function setupChannels() {
  if (!isNativeApp()) return Promise.resolve();
  if (!channelsReady) {
    channelsReady = Promise.all(CHANNELS.map((c) => LocalNotifications.createChannel(c).catch(() => {}))).catch(() => {});
  }
  return channelsReady;
}

export async function notifyPermission() {
  if (!isNativeApp()) return "unsupported";
  try { return (await LocalNotifications.checkPermissions()).display; } catch { return "denied"; }
}

/** Ask Android for POST_NOTIFICATIONS (13+). True when granted. */
export async function requestNotifyPermission() {
  if (!isNativeApp()) return false;
  await setupChannels();
  try {
    const r = await LocalNotifications.requestPermissions();
    return r.display === "granted";
  } catch { return false; }
}

// ---- Firebase token ----
let pushRegistering = null;
async function ensurePushRegistered() {
  const info = await nativeInfo();
  if (!info.hasFirebase) return null;
  if (!pushRegistering) {
    pushRegistering = (async () => {
      const p = await PushNotifications.checkPermissions();
      if (p.receive !== "granted") return null;
      await PushNotifications.register();
      return true;
    })().catch(() => null).finally(() => { setTimeout(() => { pushRegistering = null; }, 5000); });
  }
  return pushRegistering;
}

async function signedIn(supabase) {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data?.session || null;
}

/** Register / refresh this phone for the signed-in user. */
export async function registerDevice(supabase) {
  if (!isNativeApp() || !(await signedIn(supabase))) return null;
  const info = await nativeInfo();
  const can = (await notifyPermission()) === "granted";
  if (can) ensurePushRegistered();
  const { data, error } = await supabase.rpc("register_native_device", {
    _install_id: installId(), _fcm_token: store.get(FCM_KEY) || null, _platform: "android",
    _app_version: info.versionName || null, _device_label: [info.manufacturer, info.model].filter(Boolean).join(" ") || "Android",
    _can_notify: can,
  });
  if (error) throw error;
  return data;
}

async function cancelOurs(which = ["server", "fallback"]) {
  try {
    const { notifications = [] } = await LocalNotifications.getPending();
    const ours = notifications.filter((n) => which.includes(n?.extra?.source)).map((n) => ({ id: n.id }));
    if (ours.length) await LocalNotifications.cancel({ notifications: ours });
  } catch { /* ignore */ }
}

let syncing = null;
/**
 * Pull the next reminders from the server and (re)schedule them on the phone.
 * `fallback()` returns this user's coming waqt starts [{date, prayer, at, title, body}].
 * Offline: keeps what is already scheduled.
 */
export function syncLocalNotifications(supabase, { fallback = () => [] } = {}) {
  if (!isNativeApp()) return Promise.resolve({ skipped: "web" });
  if (syncing) return syncing;
  syncing = (async () => {
    await setupChannels();
    if (!(await signedIn(supabase))) return { skipped: "signed-out" };
    try { await registerDevice(supabase); } catch { /* offline: keep going with what we have */ }
    if ((await notifyPermission()) !== "granted") {
      await cancelOurs();
      store.set(STATE_KEY, JSON.stringify({ at: Date.now(), count: 0, adhan: false }));
      return { skipped: "no-permission" };
    }
    const id = installId();
    const { data, error } = await supabase.functions.invoke("device-sync", { body: { action: "plan", install_id: id } });
    if (error || !data) return { skipped: "offline", error: error?.message };
    let fb = [];
    if (data.fallback) { try { fb = fallback() || []; } catch { fb = []; } }
    const wanted = planLocal({ items: data.items || [], until: data.until, fallback: fb, allowFallback: Boolean(data.fallback) });
    const { notifications: pending = [] } = await LocalNotifications.getPending();
    const { cancel, add } = diffPending(pending, wanted);
    if (cancel.length) await LocalNotifications.cancel({ notifications: cancel });
    if (add.length) await LocalNotifications.schedule({ notifications: add });
    const jobIds = wanted.filter((n) => n.extra.source === "server").map((n) => n.extra.job_id);
    await supabase.functions.invoke("device-sync", { body: { action: "confirm", install_id: id, job_ids: jobIds } });
    const summary = {
      at: Date.now(), count: wanted.length, serverCount: jobIds.length, wants: Boolean(data.fallback),
      adhan: wanted.some((n) => n.channelId === "namaz_adhan"), next: wanted[0]?.schedule?.at || null,
    };
    store.set(STATE_KEY, JSON.stringify(summary));
    return summary;
  })().catch((e) => ({ skipped: "error", error: String(e?.message || e) })).finally(() => { syncing = null; });
  return syncing;
}

/** Logout: unlink this phone from the account and remove its scheduled reminders. */
export async function nativeBeforeSignOut(supabase) {
  if (!isNativeApp()) return;
  try { await supabase.rpc("unregister_native_device", { _install_id: installId() }); } catch { /* offline */ }
  await cancelOurs();
  store.set(STATE_KEY, null);
  store.set(FCM_KEY, null);
  try { if ((await nativeInfo()).hasFirebase) await PushNotifications.unregister(); } catch { /* ignore */ }
}

/** Upcoming local notifications (shown on the offline screen). */
export async function upcomingLocal(limit = 5) {
  if (!isNativeApp()) return [];
  try {
    const { notifications = [] } = await LocalNotifications.getPending();
    return notifications
      .map((n) => ({ id: n.id, title: n.title, at: new Date(n.schedule?.at || 0) }))
      .filter((n) => n.at.getTime() > Date.now())
      .sort((a, b) => a.at - b.at)
      .slice(0, limit);
  } catch { return []; }
}

/**
 * Listeners: taps open the right page; a new Firebase token is saved; a data message of
 * type "sync" (or any foreground push) refreshes the local schedule. Returns a cleanup.
 */
export async function installNotificationListeners({ supabase, navigate, onSync }) {
  if (!isNativeApp()) return () => {};
  const handles = [];
  const open = (url) => {
    const path = toAppPath(url);
    if (path) navigate(path);
  };
  handles.push(await LocalNotifications.addListener("localNotificationActionPerformed", (e) => open(e?.notification?.extra?.url)));
  const info = await nativeInfo();
  if (info.hasFirebase) {
    handles.push(await PushNotifications.addListener("registration", async ({ value }) => {
      if (!value || value === store.get(FCM_KEY)) return;
      store.set(FCM_KEY, value);
      try { await registerDevice(supabase); } catch { /* retried on next open */ }
    }));
    handles.push(await PushNotifications.addListener("registrationError", () => { /* local reminders keep working */ }));
    handles.push(await PushNotifications.addListener("pushNotificationActionPerformed", (e) => open(e?.notification?.data?.url)));
    handles.push(await PushNotifications.addListener("pushNotificationReceived", (n) => {
      if (n?.data?.type === "sync") onSync?.();
    }));
  }
  return () => handles.forEach((h) => h?.remove?.());
}
