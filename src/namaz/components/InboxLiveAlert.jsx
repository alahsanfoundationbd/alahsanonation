import { useEffect, useRef } from "react";
import { FiBell, FiVolume2 } from "react-icons/fi";
import { useLocation, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { useNamaz } from "../context/NamazContext";
import { adhanEnabled, adhanPlaying, adhanSoundOn, adhanUrl } from "../lib/adhan";
import { currentSubscription } from "../lib/push";
import { playChime, playShortAdhan } from "../lib/inbox";
import { nativeRingsAdhan } from "../../native/notifications";

/**
 * A new inbox message while the portal is open: it arrives instantly (Supabase
 * Realtime), pops up at the top with a sound — the adhan, briefly, for adhan-time
 * messages — and vibrates. In a background tab without push on this device it shows
 * a system notification instead (with push, the push itself already does that).
 */
const InboxLiveAlert = () => {
  const { user, supabase, lang, platform } = useNamaz();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const where = useRef(pathname);
  where.current = pathname;

  useEffect(() => {
    if (!supabase || !user) return undefined;
    const seen = new Set();
    const onInsert = async ({ new: row }) => {
      if (!row?.id || seen.has(row.id)) return;
      seen.add(row.id);
      if (Date.now() - new Date(row.created_at).getTime() > 5 * 60000) return; // old rows (reconnect): no alarm
      const isAdhan = Boolean(row.meta?.adhan);
      // Sound: the adhan for adhan messages (unless it is already playing), a chime otherwise.
      // In the Android app the phone's own notification already rings (adhan channel): no second sound.
      if (nativeRingsAdhan()) { /* the notification rings */ } else if (isAdhan && adhanEnabled(platform) && adhanSoundOn()) {
        if (!adhanPlaying()) { const ok = await playShortAdhan(adhanUrl(platform)); if (!ok) playChime(); }
      } else {
        playChime();
      }
      try { navigator.vibrate?.(isAdhan ? [800, 300, 800, 300, 1200] : [300, 150, 300]); } catch { /* ignore */ }

      if (document.visibilityState === "visible") {
        if (where.current.startsWith("/namaz/inbox")) return; // the inbox list shows it right away
        toast.custom((tt) => (
          <button type="button" onClick={() => { toast.dismiss(tt.id); navigate(`/namaz/inbox/${row.id}`); }}
            className={`flex w-[min(92vw,24rem)] items-start gap-3 rounded-2xl border border-gray-200 bg-white p-3 text-start shadow-xl transition-opacity dark:border-slate-700 dark:bg-slate-800 ${tt.visible ? "opacity-100" : "opacity-0"}`}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xl">{isAdhan ? <FiVolume2 aria-hidden /> : <FiBell aria-hidden />}</span>
            <span className="min-w-0">
              <span className="block truncate font-semibold text-gray-900 dark:text-white">{row.title}</span>
              <span className="line-clamp-2 block text-sm text-gray-600 dark:text-slate-300">{row.body}</span>
              <span className="mt-1 block text-xs font-medium text-primary">{lang === "en" ? "Open message" : "বার্তাটি খুলুন"}</span>
            </span>
          </button>
        ), { position: "top-center", duration: isAdhan ? 15000 : 8000, id: `inbox-${row.id}` });
        return;
      }
      // Background tab: a system notification, only when this device has no push (push already shows one).
      try {
        if (!("Notification" in window) || Notification.permission !== "granted") return;
        if (await currentSubscription()) return;
        const reg = await navigator.serviceWorker?.getRegistration("/namaz");
        const opts = { body: row.body || "", icon: "/namaz-icon-192.png", badge: "/namaz-icon-192.png", tag: `inbox-${row.id}`, data: { url: `/namaz/inbox/${row.id}` }, silent: false };
        if (reg) await reg.showNotification(row.title || "Al Ahsan", opts); else new Notification(row.title || "Al Ahsan", opts);
      } catch { /* ignore */ }
    };
    const ch = supabase.channel(`inbox-live-${user.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "in_app_notifications", filter: `user_id=eq.${user.id}` }, onInsert)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [supabase, user, lang, platform, navigate]);

  return null;
};
export default InboxLiveAlert;
