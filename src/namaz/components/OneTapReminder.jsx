/* eslint-disable react/prop-types */
import { useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import { useNamaz } from "../context/NamazContext";
import { Button, Card } from "./ui";
import { pushSupported, subscribePush } from "../lib/push";
import { isNativeApp } from "../../native/platform";
import { requestNotifyPermission } from "../../native/notifications";
import { announceJamaatChange } from "../hooks/useJamaat";
import { jamaatPolicy } from "../lib/jamaat";
import { localNumber } from "../i18n";

const ALL_AT_TIME = { fajr: [0], dhuhr: [0], asr: [0], maghrib: [0], isha: [0] };
const WANT_KEY = "namaz-want-reminders-v1";

/**
 * The only thing a user does: give permission. One tap turns on push for this
 * device (in-app only if the browser blocks it), the adhan at every waqt and
 * jamaat reminders from the waqt until the jamaat. The rule (every N minutes),
 * the waqt calendar and the jamaat calendar are all set in the admin panel.
 */
const OneTapReminder = ({ jamaat }) => {
  const { lang, user, supabase, platform } = useNamaz();
  const L = (bn, en) => (lang === "en" ? en : bn);
  const [busy, setBusy] = useState(false);
  const { loaded, jp, mosque, reload } = jamaat;
  const policy = jamaatPolicy(platform?.jamaat_reminders);
  const every = localNumber(policy.repeat_minutes, lang);
  const promise = L(`ওয়াক্ত শুরু থেকে জামাত পর্যন্ত ${every} মিনিট পর পর নোটিফিকেশন, আজানের সময় আজান বাজবে। মাগরিবে ওয়াক্তের ${localNumber(policy.maghrib_lead_minutes, lang)} মিনিট আগে থেকে।`,
    `A notification every ${policy.repeat_minutes} minutes from the waqt until the jamaat, and the adhan at adhan time. For Maghrib, from ${policy.maghrib_lead_minutes} minutes before the waqt.`);

  const shell = (children, tone = "blue") => (
    <Card className={tone === "green"
      ? "border-blue-300 bg-blue-50/60 dark:border-blue-700 dark:bg-blue-900/20"
      : "border-primary/40 bg-gradient-to-br from-blue-50 to-white dark:from-slate-800 dark:to-slate-900"}>
      <div className="flex flex-wrap items-center justify-between gap-3">{children}</div>
    </Card>
  );
  const Ask = ({ action }) => shell(<>
    <div className="min-w-0 flex-1">
      <p className="text-lg font-semibold">{L("নামাজের রিমাইন্ডার পেতে চাই", "I want prayer reminders")}</p>
      <p className="text-sm text-gray-600 dark:text-slate-300">{promise} {L("শুধু অনুমতি দিন, বাকি সব নিজে থেকে চলবে।", "Just give permission; everything else runs by itself.")}</p>
    </div>
    {action}
  </>);

  if (!user) {
    return <Ask action={
      <Link to="/namaz/login" onClick={() => { try { localStorage.setItem(WANT_KEY, "1"); } catch { /* ignore */ } }}
        className="inline-flex min-h-[48px] items-center rounded-xl bg-primary px-6 text-base font-semibold text-white">{L("অনুমতি দিন", "Allow")}</Link>
    } />;
  }
  if (!loaded) return null;

  const turnOn = async () => {
    setBusy(true);
    try {
      let pushOk = false;
      if (isNativeApp()) {
        // Android app: the native notification permission; the phone then schedules the reminders itself.
        pushOk = await requestNotifyPermission();
        if (!pushOk) toast(L("ফোনে নোটিফিকেশন বন্ধ করা আছে, তাই আপাতত অ্যাপ খোলা থাকলে রিমাইন্ডার দেখাবে। সেটিংস → অ্যাপের অনুমতি থেকে চালু করুন।", "Notifications are off on this phone, so reminders show while the app is open. Turn them on in Settings → App permissions."), { icon: "ℹ️", duration: 8000 });
      } else if (pushSupported()) {
        try { await subscribePush(supabase, user.id); pushOk = true; } catch (e) {
          if (e?.message === "blocked") toast(L("ব্রাউজারে নোটিফিকেশন বন্ধ করা আছে, তাই আপাতত অ্যাপ খোলা থাকলে রিমাইন্ডার দেখাবে। ব্রাউজারের সেটিংস থেকে নোটিফিকেশন চালু করে আবার চাপুন।", "Notifications are blocked in this browser, so reminders show while the app is open. Allow notifications in browser settings and tap again."), { icon: "ℹ️", duration: 8000 });
        }
      }
      const { data: current } = await supabase.from("notification_preferences").select("prayer_offsets,push_consent_at").eq("user_id", user.id).maybeSingle();
      const offsets = { ...ALL_AT_TIME };
      for (const [k, v] of Object.entries(current?.prayer_offsets || {})) offsets[k] = [...new Set([...(Array.isArray(v) ? v : []), 0])];
      const prefs = { user_id: user.id, in_app_enabled: true, prayer_offsets: offsets, language: lang === "en" ? "en" : "bn" };
      if (pushOk) { prefs.push_enabled = true; prefs.push_consent_at = current?.push_consent_at || new Date().toISOString(); }
      const a = await supabase.from("notification_preferences").upsert(prefs, { onConflict: "user_id" });
      if (a.error) throw a.error;
      // The rule itself comes from the admin; these values only matter if the admin hands control back to users.
      const b = await supabase.from("jamaat_preferences").upsert({
        user_id: user.id, enabled: true, start_from_waqt: policy.start_from_waqt, repeat_minutes: policy.repeat_minutes,
      }, { onConflict: "user_id" });
      if (b.error) throw b.error;
      try { localStorage.removeItem(WANT_KEY); } catch { /* ignore */ }
      toast.success(L("আলহামদুলিল্লাহ! রিমাইন্ডার চালু হয়েছে", "Alhamdulillah! Reminders are on"));
      // In the Android app this event also makes the phone re-schedule its local reminders.
      announceJamaatChange(); reload();
    } catch (e) {
      toast.error(e?.message || L("সমস্যা হয়েছে", "Something went wrong"));
    }
    setBusy(false);
  };

  const turnOff = async () => {
    if (!window.confirm(L("রিমাইন্ডার বন্ধ করবেন?", "Turn reminders off?"))) return;
    setBusy(true);
    const { error } = await supabase.from("jamaat_preferences").update({ enabled: false }).eq("user_id", user.id);
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(L("রিমাইন্ডার বন্ধ করা হলো", "Reminders turned off"));
    announceJamaatChange(); reload();
  };

  if (!jp?.enabled) {
    return <Ask action={
      <Button className="!min-h-[48px] !rounded-xl !px-6 !text-base" onClick={turnOn} disabled={busy}>{busy ? "…" : L("অনুমতি দিন", "Allow")}</Button>
    } />;
  }

  return shell(<>
    <div className="min-w-0 flex-1">
      <p className="font-semibold text-blue-800 dark:text-blue-200">{L("রিমাইন্ডার চালু আছে", "Reminders are on")}</p>
      <p className="text-sm text-gray-600 dark:text-slate-300">
        {mosque ? `${mosque.name} · ` : ""}{promise}
        {!mosque && <> {L("রিমাইন্ডার পেজ থেকে আপনার মসজিদ বেছে নিন।", "Pick your mosque on the Reminders page.")}</>}
      </p>
    </div>
    <div className="flex flex-wrap gap-2">
      <Link to="/namaz/report" className="inline-flex min-h-[40px] items-center rounded-lg border border-gray-300 bg-white px-4 text-sm font-medium dark:border-slate-600 dark:bg-slate-800">{L("আমার রিপোর্ট", "My report")}</Link>
      <Button variant="ghost" onClick={turnOff} disabled={busy}>{L("বন্ধ করুন", "Turn off")}</Button>
    </div>
  </>, "green");
};
export default OneTapReminder;
