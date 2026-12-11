// Settings → App permissions: each permission, why it is needed, which feature uses it,
// its live state, and a button to ask again or open Android settings.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { App } from "@capacitor/app";
import { useNamaz } from "../context/NamazContext";
import { Button, Card, Notice, SectionTitle } from "../components/ui";
import { isNativeApp } from "../../native/platform";
import { PERMISSIONS, checkPermissions, openSettings, requestPermission } from "../../native/permissions";
import { localState, syncLocalNotifications } from "../../native/notifications";

const BADGE = {
  granted: { bn: "অনুমোদিত", en: "Granted", cls: "bg-blue-50 text-blue-800 dark:bg-blue-900/30 dark:text-blue-200" },
  denied: { bn: "অনুমতি নেই", en: "Denied", cls: "bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-200" },
  prompt: { bn: "এখনও দেওয়া হয়নি", en: "Not yet", cls: "bg-amber-50 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200" },
  unsupported: { bn: "প্রযোজ্য নয়", en: "Not applicable", cls: "bg-gray-100 text-gray-600 dark:bg-slate-800 dark:text-slate-300" },
  unknown: { bn: "জানা যায়নি", en: "Unknown", cls: "bg-gray-100 text-gray-600 dark:bg-slate-800 dark:text-slate-300" },
};

export default function AppPermissions() {
  const { lang, supabase, user } = useNamaz();
  const L = (bn, en) => (lang === "en" ? en : bn);
  const native = isNativeApp();
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState("");

  const refresh = useCallback(async () => setState(await checkPermissions()), []);
  useEffect(() => {
    refresh();
    if (!native) return undefined;
    // Back from Android settings: read the states again.
    let h;
    App.addListener("appStateChange", ({ isActive }) => { if (isActive) refresh(); }).then((x) => { h = x; });
    return () => h?.remove();
  }, [native, refresh]);

  const ask = async (key) => {
    setBusy(key);
    await requestPermission(key);
    await refresh();
    if (key === "notifications" && supabase && user) await syncLocalNotifications(supabase);
    setBusy("");
  };

  const local = native ? localState() : null;

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle right={<Link to="/namaz/notifications" className="text-sm text-primary">{L("রিমাইন্ডার", "Reminders")}</Link>}>
          {L("অ্যাপের অনুমতি", "App permissions")}
        </SectionTitle>
        {!native && <Notice tone="gold">{L("এই পেজের বোতামগুলো Android অ্যাপে কাজ করে। ওয়েবসাইটে ব্রাউজারের সেটিংস থেকে অনুমতি বদলান।", "The buttons on this page work in the Android app. On the website, change permissions in your browser settings.")}</Notice>}
        {native && local && (
          <p className="mb-3 text-sm text-gray-600 dark:text-slate-300">
            {L(`এই ফোনে ${local.count}টি রিমাইন্ডার আগে থেকে সাজানো আছে।`, `${local.count} reminders are scheduled on this phone.`)}
          </p>
        )}
        <ul className="divide-y divide-gray-100 dark:divide-slate-800">
          {PERMISSIONS.map((p) => {
            const st = state?.[p.key] || "unknown";
            const b = BADGE[st] || BADGE.unknown;
            const canAsk = native && p.key !== "system" && st !== "granted";
            return (
              <li key={p.key} className="py-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{p.name[lang === "en" ? "en" : "bn"]}</p>
                    <p className="text-xs text-gray-500">{p.android}</p>
                  </div>
                  <span className={`rounded-full px-3 py-1 text-xs font-medium ${b.cls}`}>{b[lang === "en" ? "en" : "bn"]}</span>
                </div>
                <p className="mt-2 text-sm text-gray-700 dark:text-slate-200"><span className="font-medium">{L("কেন দরকার: ", "Why: ")}</span>{p.why[lang === "en" ? "en" : "bn"]}</p>
                <p className="text-sm text-gray-600 dark:text-slate-300"><span className="font-medium">{L("যে ফিচারে লাগে: ", "Used by: ")}</span>{p.feature[lang === "en" ? "en" : "bn"]}</p>
                {native && p.key !== "system" && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {canAsk && st !== "denied" && <Button onClick={() => ask(p.key)} disabled={busy === p.key}>{L("অনুমতি দিন", "Allow")}</Button>}
                    <Button variant="outline" onClick={() => openSettings(p.key)}>{L("Android সেটিংস খুলুন", "Open Android settings")}</Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
      {native && (
        <Notice tone="gold">
          {L("ফোনে 'Force stop' করলে Android অ্যাপের সব অ্যালার্ম বন্ধ করে দেয়। অ্যাপ আবার খোলা পর্যন্ত রিমাইন্ডার আসবে না।", "If you 'Force stop' the app, Android cancels all its alarms. Reminders resume once you open the app again.")}
        </Notice>
      )}
      <p className="text-center text-sm">
        <Link to="/namaz/privacy" className="text-primary underline">{L("গোপনীয়তা নীতি", "Privacy policy")}</Link>
      </p>
    </div>
  );
}
