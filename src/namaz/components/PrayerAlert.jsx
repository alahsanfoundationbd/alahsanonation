import { useEffect, useMemo, useRef, useState } from "react";
import { FiBell } from "react-icons/fi";
import { useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import { useNamaz } from "../context/NamazContext";
import { Button, useNow } from "./ui";
import { PRAYERS, computeDay, zonedDateString } from "../lib/prayer";
import { clock, prayerLabel } from "../lib/format";
import { adhanTimesForDay, jamaatTimesForDay, prayerStream } from "../lib/jamaat";
import { sendJamaatAnswer, useJamaat } from "../hooks/useJamaat";
import { adhanEnabled, adhanPlaying, adhanSoundOn, adhanUrl, playAdhan, stopAdhan } from "../lib/adhan";
import { currentSubscription } from "../lib/push";
import { nativeRingsAdhan } from "../../native/notifications";
import { localNumber } from "../i18n";

const SEEN_KEY = "namaz-alert-seen-v2";
const readSeen = () => { try { return JSON.parse(sessionStorage.getItem(SEEN_KEY)) || {}; } catch { return {}; } };
const markSeen = (key) => { try { sessionStorage.setItem(SEEN_KEY, JSON.stringify({ ...readSeen(), [key]: 1 })); } catch { /* ignore */ } };
const ANSWERED = ["preparing", "going", "prayed", "later"];

/**
 * In-app prayer pop-up, following the same stream as the push notifications:
 * every few minutes from the start of the waqt (Maghrib: 30 minutes before it)
 * it asks the user to get ready; at the adhan time it plays the adhan like an
 * alarm; then it reminds until the jamaat starts. Opening a notification
 * (/namaz?adhan=dhuhr or /namaz?prayer=dhuhr) shows it straight away.
 */
const PrayerAlert = () => {
  const { lang, user, supabase, prayerOpts, timeZone, platform } = useNamaz();
  const L = (bn, en) => (lang === "en" ? en : bn);
  const now = useNow(10000);
  const today = zonedDateString(now, timeZone);
  const times = useMemo(() => computeDay({ ...prayerOpts, date: today }), [prayerOpts, today]);
  const { jp, mosque, answers, setAnswer } = useJamaat(today);
  const [params, setParams] = useSearchParams();
  const forcedAdhan = params.get("adhan");
  const forcedPrayer = params.get("prayer");
  // A rule's own adhan recording (from the notification link); only site files or https links.
  const forcedAudio = (() => { const a = params.get("audio") || ""; return /^\/(?!\/)/.test(a) || /^https:\/\//.test(a) ? a : ""; })();
  const audioUrl = () => forcedAudio || adhanUrl(platform);
  const [, force] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const autoPlayed = useRef({});

  // A push arriving while the portal is open: check right away instead of on the next tick.
  useEffect(() => {
    const sw = navigator.serviceWorker;
    if (!sw) return undefined;
    const onMsg = (e) => {
      if (e.data?.type !== "namaz-push") return;
      // An admin-rule push with the adhan: open the adhan pop-up here and play it (the app is open).
      if (e.data.adhan && e.data.url) {
        try {
          const u = new URL(e.data.url, window.location.origin);
          const a = u.searchParams.get("adhan");
          if (a) {
            setParams((p) => { const n = new URLSearchParams(p); n.set("adhan", a); const au = u.searchParams.get("audio"); if (au) n.set("audio", au); else n.delete("audio"); return n; }, { replace: true });
          }
        } catch { /* ignore */ }
      }
      force((n) => n + 1);
    };
    sw.addEventListener("message", onMsg);
    return () => sw.removeEventListener("message", onMsg);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const day = useMemo(() => {
    const [y, m, d] = today.split("-").map(Number);
    const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const jt = jp?.enabled ? jamaatTimesForDay({ times, date: today, timeZone, weekday, custom: jp.custom_times || {}, mosque }) : {};
    const at = adhanTimesForDay({ times, date: today, timeZone, weekday, mosque, jamaatTimes: jt, adhanBefore: jp?.adhan_before_jamaat_minutes });
    const streams = Object.fromEntries(PRAYERS.map((p) => [p, prayerStream({
      prayer: p, waqt: times[p], adhanAt: at[p], jamaatAt: jt[p] || null,
      repeat: jp?.repeat_minutes, maghribLead: jp?.maghrib_lead_minutes, maxWindow: jp?.max_window_minutes,
    })]));
    return { jt, at, streams };
  }, [jp, mosque, times, today, timeZone]);

  // Which alert (if any) is due right now.
  const alert = useMemo(() => {
    const forced = PRAYERS.includes(forcedAdhan) ? forcedAdhan : PRAYERS.includes(forcedPrayer) ? forcedPrayer : null;
    if (forced) {
      const isAdhan = forced === forcedAdhan;
      return { key: `forced:${today}:${forced}:${isAdhan ? "a" : "r"}`, prayer: forced, jamaatAt: day.jt[forced] || null, step: isAdhan ? "adhan" : "reminder", forced: true };
    }
    if (!user || !jp?.enabled) return null;
    const seen = readSeen();
    const repeatMs = (Number(jp.repeat_minutes) || 5) * 60000;
    for (const p of PRAYERS) {
      if (answers[p] && ANSWERED.includes(answers[p])) continue;
      const ev = day.streams[p] || [];
      // The latest step that has started and is still fresh.
      const cur = [...ev].reverse().find((e) => e.at <= now);
      if (!cur || now - cur.at > repeatMs) continue;
      const key = `${today}:${p}:${cur.minutes}`;
      if (!seen[key]) return { key, prayer: p, jamaatAt: day.jt[p] || null, step: cur.step };
    }
    return null;
  }, [forcedAdhan, forcedPrayer, user, jp, day, answers, now, today]);

  const name = (a) => prayerLabel(a.prayer, lang);
  function title(a) {
    if (a.step === "adhan") return L(`${name(a)}-এর আজান`, `${name(a)} adhan`);
    if (a.step === "prepare") return L(`${name(a)}-এর নামাজের সময় হয়ে আসছে`, `${name(a)} is near`);
    if (a.step === "now") return L(`${name(a)}-এর জামাত শুরু হচ্ছে`, `${name(a)} jamaat is starting`);
    return L(`${name(a)}-এর জামাতের প্রস্তুতি নিন`, `Get ready for ${name(a)} jamaat`);
  }
  function body(a) {
    const left = a.jamaatAt ? Math.max(0, Math.ceil((a.jamaatAt - Date.now()) / 60000)) : null;
    if (!a.jamaatAt) return L("নামাজের দিকে আসুন, কল্যাণের দিকে আসুন।", "Come to prayer, come to success.");
    if (a.step === "now") return L(`জামাত এখন (${clock(a.jamaatAt, timeZone, lang)})। আল্লাহ কবুল করুন।`, `The jamaat is now (${clock(a.jamaatAt, timeZone, lang)}). May Allah accept it.`);
    return L(`জামাত ${clock(a.jamaatAt, timeZone, lang)}-এ, আর ${localNumber(left, lang)} মিনিট বাকি। অজু করে প্রস্তুত হয়ে নিন।`, `Jamaat at ${clock(a.jamaatAt, timeZone, lang)}, ${left} minutes left. Make wudu and get ready.`);
  }

  // The adhan plays at the adhan time (once per alert); a system notification
  // covers a tab in the background when this device has no server push.
  useEffect(() => {
    if (!alert || autoPlayed.current[alert.key]) return;
    autoPlayed.current[alert.key] = true;
    if (alert.step === "adhan" && adhanEnabled(platform) && adhanSoundOn() && !nativeRingsAdhan()) {
      playAdhan(audioUrl()).then(setPlaying);
    }
    if (!alert.forced && "Notification" in window && Notification.permission === "granted") {
      currentSubscription().then(async (sub) => {
        if (sub) return; // the server push already reaches this device
        const reg = await navigator.serviceWorker?.getRegistration("/namaz");
        reg?.showNotification(title(alert), {
          body: body(alert), icon: "/namaz-icon-192.png", badge: "/namaz-icon-192.png",
          tag: `jamaat:${today}:${alert.prayer}`, renotify: true, requireInteraction: true,
          vibrate: alert.step === "adhan" ? [800, 300, 800, 300, 1200] : [300, 150, 300, 150, 600],
          data: { url: `/namaz?${alert.step === "adhan" ? "adhan" : "prayer"}=${alert.prayer}` },
        });
      }).catch(() => {});
    }
    if (navigator.vibrate) navigator.vibrate(alert.step === "adhan" ? [800, 300, 800, 300, 1200] : [300, 150, 300]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alert?.key]);

  if (!alert) return null;
  const minutesLeft = alert.jamaatAt ? Math.max(0, Math.ceil((alert.jamaatAt - now) / 60000)) : null;
  const close = () => {
    stopAdhan(); setPlaying(false); markSeen(alert.key);
    if (alert.forced) { params.delete("adhan"); params.delete("prayer"); params.delete("audio"); setParams(params, { replace: true }); }
    force((n) => n + 1);
  };
  const answer = async (response) => {
    if (!user) return close();
    setBusy(true);
    try {
      await sendJamaatAnswer(supabase, { date: today, prayer: alert.prayer, response });
      setAnswer(alert.prayer, response);
      toast.success(response === "preparing" ? L("মাশাআল্লাহ! জামাত শুরুর সময় একবার জানানো হবে", "MashaAllah! We'll call once when the jamaat starts")
        : response === "prayed" ? L("আলহামদুলিল্লাহ! ট্র্যাকারে লেখা হয়েছে", "Alhamdulillah! Saved to your tracker")
        : L("ঠিক আছে, পরে পড়ে নিতে ভুলবেন না", "OK, don't forget to pray"));
      close();
    } catch (e) {
      toast.error(e?.message || L("সমস্যা হয়েছে", "Something went wrong"));
    }
    setBusy(false);
  };
  const toggleAdhan = async () => {
    if (adhanPlaying()) { stopAdhan(); setPlaying(false); } else setPlaying(await playAdhan(audioUrl()));
  };
  const isAdhan = alert.step === "adhan";

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/50 p-4 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="namaz-alert-title">
      <div className="w-full max-w-md overflow-hidden rounded-3xl bg-white text-gray-800 shadow-2xl dark:bg-slate-900 dark:text-slate-100">
        <div className={`p-6 text-center text-white ${isAdhan ? "bg-gradient-to-br from-[#1E5FAF] to-[#0F3D7A]" : "bg-gradient-to-br from-[#4A90E2] to-[#3A75C4]"}`}>
          <FiBell className="mx-auto text-5xl text-primary" aria-hidden />
          <h2 id="namaz-alert-title" className="mt-2 text-2xl font-bold">{title(alert)}</h2>
          {isAdhan && <p className="mt-1 text-sm opacity-90">{L("হাইয়া আলাস সালাহ · হাইয়া আলাল ফালাহ", "Hayya ʿalas-salah · Hayya ʿalal-falah")}</p>}
          {minutesLeft !== null && alert.step !== "now" && (
            <p className="mt-4 font-mono text-4xl font-semibold">{localNumber(minutesLeft, lang)} <span className="text-base font-normal">{L("মিনিট পর জামাত", "min to jamaat")}</span></p>
          )}
        </div>
        <div className="space-y-4 p-5">
          <p className="text-center text-gray-700 dark:text-slate-200">{body(alert)}{mosque && alert.jamaatAt ? ` (${mosque.name})` : ""}</p>
          {adhanEnabled(platform) && (
            <Button variant={isAdhan ? "primary" : "outline"} className="w-full" onClick={toggleAdhan}>{playing ? L("আজান থামান", "Stop adhan") : L("আজান শুনুন", "Play adhan")}</Button>
          )}
          {user ? (
            <div className="grid gap-2">
              {alert.jamaatAt && alert.step !== "now" && <Button className="!min-h-[48px] !text-base" disabled={busy} onClick={() => answer("preparing")}>{L("প্রস্তুত হচ্ছি", "Getting ready")}</Button>}
              <div className="grid grid-cols-2 gap-2">
                <Button variant="gold" disabled={busy} onClick={() => answer("prayed")}>{L("পড়ে ফেলেছি", "Already prayed")}</Button>
                <Button variant="outline" disabled={busy} onClick={() => answer("later")}>{L("পরে পড়ব", "Later")}</Button>
              </div>
            </div>
          ) : null}
          <button type="button" className="block w-full text-center text-sm text-gray-500 hover:underline dark:text-slate-400" onClick={close}>{L("এখন বন্ধ করুন", "Close for now")}</button>
        </div>
      </div>
    </div>
  );
};
export default PrayerAlert;
