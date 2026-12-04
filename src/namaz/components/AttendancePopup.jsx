import { useEffect, useState } from "react";
import { FiCheckCircle } from "react-icons/fi";
import { useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import { useNamaz } from "../context/NamazContext";
import { prayerLabel } from "../lib/format";
import { zonedDateString } from "../lib/prayer";
import { ATT_RESPONSES, ATT_STYLE, attLabel, sendAttendance, thanksText } from "../lib/attendance";

const PRAYERS = ["fajr", "dhuhr", "asr", "maghrib", "isha", "jumuah"];

/**
 * হাজিরা pop-up: opened by an attendance notification (/namaz?attend=dhuhr&d=2026-12-04)
 * or by a push that arrives while the portal is open. Three answers:
 * নামাজ পড়েছি · নামাজ পড়িনি · কাজা আদায় করেছি.
 */
const AttendancePopup = () => {
  const { lang, user, supabase, timeZone } = useNamaz();
  const L = (bn, en) => (lang === "en" ? en : bn);
  const [params, setParams] = useSearchParams();
  const [busy, setBusy] = useState(false);
  const prayer = PRAYERS.includes(params.get("attend")) ? params.get("attend") : null;
  const dateParam = params.get("d");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dateParam || "") ? dateParam : zonedDateString(new Date(), timeZone);

  // A push arriving while the portal is open: show the pop-up here right away.
  useEffect(() => {
    const sw = navigator.serviceWorker;
    if (!sw) return undefined;
    const onMsg = (e) => {
      if (e.data?.type !== "namaz-push" || !e.data.attendance || !e.data.url) return;
      try {
        const u = new URL(e.data.url, window.location.origin);
        const a = u.searchParams.get("attend");
        if (a) setParams((p) => { const n = new URLSearchParams(p); n.set("attend", a); n.set("d", u.searchParams.get("d") || ""); return n; }, { replace: true });
      } catch { /* ignore */ }
    };
    sw.addEventListener("message", onMsg);
    return () => sw.removeEventListener("message", onMsg);
  }, [setParams]);

  useEffect(() => { if (prayer && navigator.vibrate) navigator.vibrate([400, 200, 400]); }, [prayer]);

  if (!prayer) return null;
  const close = () => setParams((p) => { const n = new URLSearchParams(p); n.delete("attend"); n.delete("d"); return n; }, { replace: true });
  const answer = async (response) => {
    setBusy(true);
    try {
      await sendAttendance(supabase, { date, prayer, response, source: "popup" });
      toast.success(thanksText(response, lang), { duration: 6000 });
      close();
    } catch (e) {
      toast.error(e?.message || L("সংরক্ষণ করা যায়নি", "Could not save"));
    }
    setBusy(false);
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-end justify-center bg-black/50 p-4 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="att-title">
      <div className="w-full max-w-md overflow-hidden rounded-3xl bg-white text-gray-800 shadow-2xl dark:bg-slate-900 dark:text-slate-100">
        <div className="bg-gradient-to-br from-[#1E5FAF] to-[#0F3D7A] p-6 text-center text-white">
          <FiCheckCircle className="mx-auto text-5xl text-primary" aria-hidden />
          <h2 id="att-title" className="mt-2 text-2xl font-bold">{L("নামাজের হাজিরা", "Prayer attendance")}</h2>
          <p className="mt-1 text-sm opacity-90">{prayerLabel(prayer === "jumuah" ? "dhuhr" : prayer, lang)}{prayer === "jumuah" ? L(" (জুমা)", " (Jumu'ah)") : ""} · {date}</p>
        </div>
        <div className="space-y-3 p-5">
          {user ? (
            <>
              <p className="text-center text-gray-700 dark:text-slate-200">{L("আসসালামু আলাইকুম। আপনি কি এই ওয়াক্তের নামাজ পড়েছেন?", "Assalamu alaikum. Did you pray this prayer?")}</p>
              {ATT_RESPONSES.map((r) => (
                <button key={r} type="button" disabled={busy} onClick={() => answer(r)}
                  className={`flex min-h-[52px] w-full items-center justify-center rounded-xl text-base font-semibold disabled:opacity-50 ${ATT_STYLE[r]}`}>
                  {attLabel(r, lang)}
                </button>
              ))}
            </>
          ) : (
            <p className="text-center">{L("হাজিরা দিতে আগে লগইন করুন।", "Please log in to answer.")}</p>
          )}
          <button type="button" className="block w-full text-center text-sm text-gray-500 hover:underline dark:text-slate-400" onClick={close}>{L("পরে উত্তর দেব", "Answer later")}</button>
        </div>
      </div>
    </div>
  );
};
export default AttendancePopup;
