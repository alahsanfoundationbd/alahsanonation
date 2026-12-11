/* eslint-disable react/prop-types */
// Everything the Android app adds around the existing pages. Renders nothing on the website.
// - Android back button: back in history, or minimise on the home screen
// - offline screen (scheduled prayer reminders still ring)
// - first-run permission screen (notifications; location optional)
// - notification taps / app links / Google sign-in return
// - keeps the phone's local reminder schedule in step with the server
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { App } from "@capacitor/app";
import { Network } from "@capacitor/network";
import { SplashScreen } from "@capacitor/splash-screen";
import { useNamaz } from "../namaz/context/NamazContext";
import { JAMAAT_CHANGED } from "../namaz/hooks/useJamaat";
import { PRAYERS, addDays, computeDay, zonedDateString } from "../namaz/lib/prayer";
import { prayerLabel } from "../namaz/lib/format";
import { isNativeApp, toAppPath } from "./platform";
import { completeAppAuth } from "./googleAuth";
import { installNotificationListeners, setupChannels, syncLocalNotifications, upcomingLocal } from "./notifications";
import { requestPermission } from "./permissions";

const ONBOARD_KEY = "namaz-native-onboarded-v1";
const HOME_PATHS = ["/", "/namaz"];

export default function NativeAppShell() {
  if (!isNativeApp()) return null;
  return <Shell />;
}

function Shell() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { supabase, user, prayerOpts, lang } = useNamaz();
  const L = (bn, en) => (lang === "en" ? en : bn);
  const [offline, setOffline] = useState(false);
  const [offlineHidden, setOfflineHidden] = useState(false);
  const [upcoming, setUpcoming] = useState([]);
  const [onboard, setOnboard] = useState(() => { try { return !localStorage.getItem(ONBOARD_KEY); } catch { return false; } });
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  const optsRef = useRef(prayerOpts);
  optsRef.current = prayerOpts;
  const langRef = useRef(lang);
  langRef.current = lang;

  // Offline fallback: waqt start (adhan) for the next 3 days from the phone's prayer engine.
  const fallback = useCallback(() => {
    const opts = optsRef.current;
    if (!opts?.latitude) return [];
    const en = langRef.current === "en";
    const today = zonedDateString(new Date(), opts.timeZone);
    const out = [];
    for (let d = 0; d < 3; d++) {
      const date = addDays(today, d);
      const times = computeDay({ ...opts, date });
      for (const prayer of PRAYERS) {
        if (!times[prayer]) continue;
        const name = prayerLabel(prayer, en ? "en" : "bn");
        out.push({
          date, prayer, at: times[prayer].toISOString(),
          title: en ? `${name} — time for the adhan` : `${name}-এর আজানের সময়`,
          body: en ? "The waqt has begun. Let's get ready for salah." : "ওয়াক্ত শুরু হয়েছে। চলুন নামাজের প্রস্তুতি নিই।",
        });
      }
    }
    return out;
  }, []);

  // Reminders were just switched on: the server plans them within ~10 minutes, so look again then.
  const retry = useRef(null);
  const sync = useCallback(() => {
    if (!supabase) return;
    syncLocalNotifications(supabase, { fallback }).then((r) => {
      clearTimeout(retry.current);
      if (r?.wants && r.serverCount === 0) retry.current = setTimeout(() => syncLocalNotifications(supabase, { fallback }), 11 * 60 * 1000);
    });
  }, [supabase, fallback]);

  // Start: channels, splash, open the prayer portal.
  useEffect(() => {
    document.documentElement.classList.add("native-app");
    setupChannels();
    SplashScreen.hide().catch(() => {});
    if (pathRef.current === "/") navigate("/namaz", { replace: true });
  }, [navigate]);

  // Android back button.
  useEffect(() => {
    let h;
    App.addListener("backButton", ({ canGoBack }) => {
      if (document.querySelector("dialog[open], .modal-open")) { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); return; }
      if (canGoBack && !HOME_PATHS.includes(pathRef.current)) window.history.back();
      else if (pathRef.current !== "/namaz") navigate("/namaz", { replace: true });
      else App.minimizeApp();
    }).then((x) => { h = x; });
    return () => h?.remove();
  }, [navigate]);

  // Network.
  useEffect(() => {
    let h;
    const apply = async (connected) => {
      setOffline(!connected);
      if (!connected) { setOfflineHidden(false); setUpcoming(await upcomingLocal()); }
    };
    Network.getStatus().then((s) => apply(s.connected)).catch(() => {});
    Network.addListener("networkStatusChange", (s) => { apply(s.connected); if (s.connected) sync(); }).then((x) => { h = x; });
    return () => h?.remove();
  }, [sync]);

  // Links into the app: Google sign-in return, portal links.
  useEffect(() => {
    let h;
    App.addListener("appUrlOpen", async ({ url }) => {
      if (supabase) {
        const auth = await completeAppAuth(supabase, url);
        if (auth) {
          if (auth.ok) { toast.success(L("লগইন সফল হয়েছে", "Signed in")); navigate(auth.next, { replace: true }); }
          else toast.error(auth.error || L("লগইন হয়নি", "Sign-in failed"));
          return;
        }
      }
      const path = toAppPath(url);
      if (path) navigate(path);
    }).then((x) => { h = x; });
    return () => h?.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, navigate]);

  // Notification taps, Firebase token, server "sync" messages.
  useEffect(() => {
    if (!supabase) return undefined;
    let cleanup = () => {};
    let alive = true;
    installNotificationListeners({ supabase, navigate, onSync: sync }).then((c) => { if (alive) cleanup = c; else c(); });
    return () => { alive = false; cleanup(); };
  }, [supabase, navigate, sync]);

  // Keep the local schedule fresh: sign-in, location/settings change, jamaat change, resume, every 30 min.
  useEffect(() => { if (user) sync(); }, [user, prayerOpts, sync]);
  // After answering a reminder or marking a prayer (any page), drop reminders the server would now skip.
  const lastNav = useRef(0);
  useEffect(() => {
    if (!user || Date.now() - lastNav.current < 2 * 60 * 1000) return;
    lastNav.current = Date.now();
    sync();
  }, [pathname, user, sync]);
  useEffect(() => {
    let h;
    const onChange = () => sync();
    window.addEventListener(JAMAAT_CHANGED, onChange);
    window.addEventListener("namaz-tracking-changed", onChange);
    App.addListener("appStateChange", ({ isActive }) => { if (isActive) sync(); }).then((x) => { h = x; });
    const timer = setInterval(sync, 30 * 60 * 1000);
    return () => { window.removeEventListener(JAMAAT_CHANGED, onChange); window.removeEventListener("namaz-tracking-changed", onChange); h?.remove(); clearInterval(timer); };
  }, [sync]);

  const finishOnboarding = () => {
    try { localStorage.setItem(ONBOARD_KEY, new Date().toISOString()); } catch { /* ignore */ }
    setOnboard(false);
    sync();
  };

  return (
    <>
      {onboard && <Onboarding L={L} onDone={finishOnboarding} />}
      {offline && !offlineHidden && !onboard && (
        <div role="alertdialog" aria-labelledby="offline-title" className="fixed inset-0 z-[9998] flex items-center justify-center bg-white/95 p-6 dark:bg-slate-900/95">
          <div className="w-full max-w-sm text-center">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-blue-50 text-3xl dark:bg-slate-800" aria-hidden="true">📶</div>
            <h2 id="offline-title" className="text-xl font-bold text-primary">{L("ইন্টারনেট সংযোগ নেই", "No internet connection")}</h2>
            <p className="mt-2 text-sm text-gray-600 dark:text-slate-300">
              {L("চিন্তা নেই, আগে থেকে সাজানো নামাজের নোটিফিকেশন ও আজান সময়মতো বাজবে। সংযোগ ফিরলে সব আবার হালনাগাদ হবে।",
                "Don't worry: prayer notifications and the adhan already scheduled will still ring on time. Everything updates when you're back online.")}
            </p>
            {upcoming.length > 0 && (
              <ul className="mt-4 space-y-1 rounded-xl border border-blue-100 bg-blue-50/60 p-3 text-start text-sm dark:border-slate-700 dark:bg-slate-800">
                <li className="mb-1 font-semibold">{L("পরের নোটিফিকেশন", "Next notifications")}</li>
                {upcoming.map((n) => (
                  <li key={n.id} className="flex justify-between gap-3">
                    <span className="truncate">{n.title}</span>
                    <span className="shrink-0 tabular-nums text-gray-500">{n.at.toLocaleTimeString(lang === "en" ? "en-GB" : "bn-BD", { hour: "numeric", minute: "2-digit" })}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-5 flex justify-center gap-2">
              <button type="button" className="min-h-[44px] rounded-xl bg-primary px-5 font-semibold text-white"
                onClick={async () => { const s = await Network.getStatus(); if (s.connected) { setOffline(false); window.location.reload(); } else toast(L("এখনও সংযোগ নেই", "Still offline")); }}>
                {L("আবার চেষ্টা করুন", "Try again")}
              </button>
              <button type="button" className="min-h-[44px] rounded-xl border border-gray-300 px-5 dark:border-slate-600" onClick={() => setOfflineHidden(true)}>
                {L("বন্ধ করুন", "Close")}
              </button>
            </div>
          </div>
        </div>
      )}
      {offline && offlineHidden && (
        <div className="fixed inset-x-0 top-0 z-[9997] bg-amber-500 px-3 py-1 text-center text-xs font-medium text-white">{L("অফলাইন", "Offline")}</div>
      )}
    </>
  );
}

function Onboarding({ L, onDone }) {
  const [notif, setNotif] = useState("prompt");
  const [loc, setLoc] = useState("prompt");
  const [busy, setBusy] = useState(false);
  const ask = async (key, set) => { setBusy(true); set(await requestPermission(key)); setBusy(false); };
  const Row = ({ title, text, status, onAsk, optional }) => (
    <div className="rounded-xl border border-gray-200 p-4 text-start dark:border-slate-700">
      <p className="font-semibold">{title}{optional && <span className="ms-2 text-xs font-normal text-gray-500">{L("ঐচ্ছিক", "optional")}</span>}</p>
      <p className="mt-1 text-sm text-gray-600 dark:text-slate-300">{text}</p>
      <div className="mt-3">
        {status === "granted"
          ? <span className="inline-flex items-center rounded-lg bg-blue-50 px-3 py-2 text-sm font-medium text-blue-800 dark:bg-blue-900/30 dark:text-blue-200">✓ {L("অনুমতি দেওয়া হয়েছে", "Allowed")}</span>
          : status === "denied"
            ? <span className="text-sm text-gray-600 dark:text-slate-300">{L("অনুমতি দেওয়া হয়নি। পরে সেটিংস → অ্যাপের অনুমতি থেকে চালু করতে পারবেন।", "Not allowed. You can turn it on later in Settings → App permissions.")}</span>
            : <button type="button" disabled={busy} onClick={onAsk} className="min-h-[44px] rounded-xl bg-primary px-5 font-semibold text-white disabled:opacity-60">{L("অনুমতি দিন", "Allow")}</button>}
      </div>
    </div>
  );
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="onboard-title" className="fixed inset-0 z-[9999] overflow-y-auto bg-white p-6 dark:bg-slate-900">
      <div className="mx-auto flex min-h-full max-w-md flex-col justify-center gap-4 py-6">
        <img src="/namaz-app-icon.png" alt="" className="mx-auto h-20 w-20 rounded-2xl" />
        <div className="text-center">
          <h1 id="onboard-title" className="text-2xl font-bold text-primary">{L("আসসালামু আলাইকুম", "Assalamu alaikum")}</h1>
          <p className="mt-2 text-gray-600 dark:text-slate-300">{L("আল-আহসান নামাজ অ্যাপ আপনাকে সময়মতো আজান ও জামাতের কথা মনে করিয়ে দেবে। এজন্য দুটি অনুমতি লাগবে।", "The Al Ahsan Namaz app reminds you of the adhan and the jamaat on time. It needs two permissions for that.")}</p>
        </div>
        <Row title={L("নোটিফিকেশন", "Notifications")}
          text={L("ওয়াক্ত শুরু হলে আজান বাজবে এবং জামাত পর্যন্ত ধাপে ধাপে রিমাইন্ডার আসবে, অ্যাপ বন্ধ বা ইন্টারনেট না থাকলেও।", "The adhan rings when the waqt begins and step-by-step reminders come until the jamaat, even when the app is closed or offline.")}
          status={notif} onAsk={() => ask("notifications", setNotif)} />
        <Row optional title={L("লোকেশন", "Location")}
          text={L("আপনার এলাকার সঠিক নামাজের সময়ের জন্য। না দিলে রিমাইন্ডার পেজ থেকে জেলা বেছে নিতে পারবেন।", "For accurate prayer times where you are. Without it, pick your district on the Reminders page.")}
          status={loc} onAsk={() => ask("location", setLoc)} />
        <p className="text-center text-xs text-gray-500">{L("ক্যামেরা, মাইক্রোফোন বা ব্যাকগ্রাউন্ড লোকেশন অ্যাপ চায় না।", "The app never asks for the camera, microphone or background location.")}</p>
        <button type="button" onClick={onDone} className="min-h-[48px] rounded-xl bg-primary px-6 text-base font-semibold text-white">
          {notif === "granted" ? L("শুরু করি", "Let's start") : L("পরে করব", "Later")}
        </button>
      </div>
    </div>
  );
}
