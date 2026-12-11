// Permission dashboard data for the Android app (and a read-only view on the website).
// Only permissions an existing feature needs are listed. Camera, microphone and background
// location are not requested at all: no feature of the portal uses them.
import { LocalNotifications } from "@capacitor/local-notifications";
import { Geolocation } from "@capacitor/geolocation";
import { AlAhsanNative, nativeInfo } from "./bridge";
import { isNativeApp } from "./platform";
import { requestNotifyPermission } from "./notifications";

const asStatus = (v) => (v === "granted" ? "granted" : v === "denied" ? "denied" : v === "prompt" || v === "prompt-with-rationale" ? "prompt" : v || "unknown");

export const PERMISSIONS = [
  {
    key: "notifications", android: "POST_NOTIFICATIONS",
    name: { bn: "নোটিফিকেশন", en: "Notifications" },
    why: { bn: "আজান, ওয়াক্ত ও জামাতের রিমাইন্ডার এবং ঘোষণা দেখাতে।", en: "To show the adhan, waqt and jamaat reminders and announcements." },
    feature: { bn: "নামাজের রিমাইন্ডার, আজান, ঘোষণা", en: "Prayer reminders, adhan, announcements" },
  },
  {
    key: "exactAlarm", android: "SCHEDULE_EXACT_ALARM",
    name: { bn: "সময়মতো অ্যালার্ম", en: "Alarms & reminders" },
    why: { bn: "আজান ও রিমাইন্ডার যেন ঠিক মিনিটে বাজে (না দিলে কয়েক মিনিট দেরি হতে পারে)।", en: "So the adhan and reminders ring on the exact minute (otherwise they may be a few minutes late)." },
    feature: { bn: "আজান ও জামাতের রিমাইন্ডার", en: "Adhan and jamaat reminders" },
  },
  {
    key: "location", android: "ACCESS_COARSE_LOCATION / ACCESS_FINE_LOCATION",
    name: { bn: "লোকেশন (ঐচ্ছিক)", en: "Location (optional)" },
    why: { bn: "আপনার এলাকার নামাজের সময় বের করতে। না দিলে জেলা নিজে বেছে নিতে পারবেন।", en: "To work out prayer times for where you are. Without it you can pick your district yourself." },
    feature: { bn: "নামাজের সময় (GPS দিয়ে লোকেশন)", en: "Prayer times (location by GPS)" },
  },
  {
    key: "battery", android: "Battery optimization",
    name: { bn: "ব্যাটারি অপটিমাইজেশন", en: "Battery optimization" },
    why: { bn: "কিছু ফোন (Xiaomi, Oppo, Vivo, Samsung) অ্যাপের অ্যালার্ম আটকে দেয়। রিমাইন্ডার না এলে এখানে অ্যাপকে 'Unrestricted' করুন।", en: "Some phones block app alarms. If reminders don't arrive, set the app to 'Unrestricted' here." },
    feature: { bn: "অ্যাপ বন্ধ থাকলেও রিমাইন্ডার", en: "Reminders while the app is closed" },
  },
  {
    key: "system", android: "INTERNET · ACCESS_NETWORK_STATE · RECEIVE_BOOT_COMPLETED · VIBRATE · WAKE_LOCK",
    name: { bn: "ইন্টারনেট, নেটওয়ার্ক, ফোন চালু হলে, ভাইব্রেশন", en: "Internet, network, after restart, vibration" },
    why: { bn: "ডেটা আনা, অফলাইন বোঝা, ফোন রিস্টার্টের পর রিমাইন্ডার আবার সাজানো ও ভাইব্রেশন। Android এগুলো ইনস্টলের সময়ই দেয়।", en: "Loading data, detecting offline, re-scheduling reminders after a restart, vibration. Android grants these at install." },
    feature: { bn: "পুরো অ্যাপ", en: "Whole app" },
  },
];

/** Current state of every listed permission. */
export async function checkPermissions() {
  const out = { notifications: "unknown", exactAlarm: "unknown", location: "unknown", battery: "unknown", system: "granted" };
  if (!isNativeApp()) {
    out.notifications = typeof Notification !== "undefined" ? asStatus(Notification.permission === "default" ? "prompt" : Notification.permission) : "unsupported";
    try { out.location = asStatus((await navigator.permissions.query({ name: "geolocation" })).state); } catch { out.location = "unknown"; }
    out.exactAlarm = out.battery = out.system = "unsupported";
    return out;
  }
  const info = await nativeInfo();
  try { out.notifications = asStatus((await LocalNotifications.checkPermissions()).display); } catch { /* keep unknown */ }
  try {
    out.exactAlarm = Number(info.sdkInt) >= 31 ? asStatus((await LocalNotifications.checkExactNotificationSetting()).exact_alarm) : "granted";
  } catch { out.exactAlarm = "unknown"; }
  try {
    const g = await Geolocation.checkPermissions();
    out.location = asStatus(g.location === "granted" || g.coarseLocation === "granted" ? "granted" : g.location);
  } catch { out.location = "unknown"; }
  try { out.battery = (await AlAhsanNative.isIgnoringBatteryOptimizations()).ignoring ? "granted" : "prompt"; } catch { out.battery = "unknown"; }
  return out;
}

/** Ask for one permission. Returns the new status. Never throws. */
export async function requestPermission(key) {
  try {
    if (key === "notifications") return (await requestNotifyPermission()) ? "granted" : "denied";
    if (key === "exactAlarm") { await LocalNotifications.changeExactNotificationSetting(); return (await checkPermissions()).exactAlarm; }
    if (key === "location") {
      const g = await Geolocation.requestPermissions({ permissions: ["coarseLocation", "location"] });
      return asStatus(g.location === "granted" || g.coarseLocation === "granted" ? "granted" : g.location);
    }
    if (key === "battery") { await AlAhsanNative.openBatteryOptimizationSettings(); return "prompt"; }
  } catch { /* fall through */ }
  return "unknown";
}

/** Open the Android settings screen for one permission (or the app's page). */
export async function openSettings(key) {
  try {
    if (key === "notifications") return await AlAhsanNative.openNotificationSettings({});
    if (key === "exactAlarm") return await LocalNotifications.changeExactNotificationSetting();
    if (key === "battery") return await AlAhsanNative.openBatteryOptimizationSettings();
    return await AlAhsanNative.openAppSettings();
  } catch { /* ignore */ }
  return null;
}
