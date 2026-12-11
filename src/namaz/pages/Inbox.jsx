/* eslint-disable react/prop-types */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import toast from "react-hot-toast";
import { FaArrowLeft, FaCheckDouble, FaEnvelope, FaRegStar, FaStar, FaTrash, FaUndo } from "react-icons/fa";
import { FiAlertCircle, FiBarChart2, FiBell, FiBookOpen, FiCheckSquare, FiInbox, FiSearch, FiSpeaker, FiStar, FiTrash2, FiUsers, FiVolume2, FiMail } from "react-icons/fi";
import { useBranding } from "../../context/BrandingContext";
import { useNamaz } from "../context/NamazContext";
import { Button, Spinner } from "../components/ui";
import { currentSubscription, pushSupported, subscribePush } from "../lib/push";
import { INBOX_CATEGORIES, INBOX_FOLDERS, KIND_LABELS, VIA_LABELS, actionTarget, folderItems, hasPrayedAction, inboxCategory, searchItems, trackerPrayer, upsertItem } from "../lib/inbox";

const DONE = ["on_time", "late", "qada", "jamaat"];
const newestFirst = (list) => [...list].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

/** One calm icon per kind of message (brand blue; important ones stand out). */
function KindIcon({ n, size = "h-10 w-10" }) {
  const k = n.kind || "";
  const Icon = n.meta?.adhan ? FiVolume2
    : ["brain_missed", "brain_last_call"].includes(k) || n.meta?.important ? FiAlertCircle
      : inboxCategory(k) === "attendance" ? FiCheckSquare
        : k === "brain_report" ? FiBarChart2
          : k === "guardian" ? FiUsers
            : k === "nasihat" ? FiBookOpen
              : inboxCategory(k) === "admin" ? FiSpeaker : FiBell;
  const strong = n.meta?.important || ["brain_missed", "brain_last_call"].includes(k);
  return <span className={`flex ${size} shrink-0 items-center justify-center rounded-full ${strong ? "bg-primary text-white" : "bg-primary/10 text-primary"}`}><Icon aria-hidden /></span>;
}

/**
 * Message inbox behind the bell, like Gmail: every message the engine sends to this
 * user's own ID (reminders, Gmail, nasihat, হাজিরা, admin messages) is kept here, even
 * when the phone was off. Folders: সব / অপঠিত / তারকা / ট্র্যাশ. Users read, star,
 * mark unread, delete and restore messages; tick several to act on them together.
 */
const Inbox = () => {
  const { user, profile, supabase, refreshUnread, lang, timeZone } = useNamaz();
  const { settings: site } = useBranding();
  const [folder, setFolder] = useState("all");
  const [cat, setCat] = useState("all");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState([]);
  const { id: openId } = useParams();
  const navigate = useNavigate();
  const L = (bn, en) => (lang === "en" ? en : bn);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tracked, setTracked] = useState({});
  const [push, setPush] = useState("checking");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    if (!supabase || !user) return;
    const { data } = await supabase.from("in_app_notifications").select("*").eq("user_id", user.id)
      .order("created_at", { ascending: false }).limit(300);
    setItems(data || []);
    setLoading(false);
  }, [supabase, user]);
  useEffect(() => { load(); }, [load]);

  // New messages appear instantly (Supabase Realtime).
  useEffect(() => {
    if (!supabase || !user) return undefined;
    const ch = supabase.channel(`inbox-page-${user.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "in_app_notifications", filter: `user_id=eq.${user.id}` }, (e) => {
        if (e.eventType !== "DELETE") setItems((prev) => upsertItem(prev, e.new));
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [supabase, user]);

  const list = useMemo(() => {
    const inFolder = folderItems(newestFirst(items), folder);
    return searchItems(cat === "all" ? inFolder : inFolder.filter((i) => inboxCategory(i.kind) === cat), q);
  }, [items, folder, cat, q]);
  useEffect(() => { setPicked([]); }, [folder, cat]);

  // Star / unstar, delete / restore, read / unread (one or many).
  const act = async (ids, action) => {
    if (!ids.length) return;
    const now = new Date().toISOString();
    const patch = { star: { starred_at: now }, unstar: { starred_at: null }, delete: { deleted_at: now }, restore: { deleted_at: null }, read: { read_at: now }, unread: { read_at: null } }[action];
    setItems((prev) => prev.map((i) => (ids.includes(i.id) ? { ...i, ...patch, ...(action === "delete" && !i.read_at ? { read_at: now } : {}) } : i)));
    setPicked([]);
    const { error } = await supabase.rpc("inbox_update", { _ids: ids, _action: action });
    if (error) { toast.error(L("করা যায়নি, আবার চেষ্টা করুন", "Could not update, try again")); load(); }
    else if (action === "delete") toast.success(ids.length > 1 ? L(`${ids.length.toLocaleString("bn-BD")}টি বার্তা ট্র্যাশে`, `${ids.length} moved to trash`) : L("বার্তা ট্র্যাশে সরানো হয়েছে", "Moved to trash"));
    refreshUnread();
  };
  const open = openId ? items.find((i) => i.id === openId) : null;

  // Opening a message marks only that message read (like email).
  useEffect(() => {
    if (!supabase || !open || open.read_at) return;
    const now = new Date().toISOString();
    setItems((prev) => prev.map((i) => (i.id === open.id ? { ...i, read_at: now } : i)));
    supabase.rpc("mark_notifications_read", { _ids: [open.id] }).then(() => refreshUnread());
  }, [supabase, open, refreshUnread]);

  const markAllRead = async () => {
    setBusy("all");
    await supabase.rpc("mark_notifications_read", { _ids: null });
    const now = new Date().toISOString();
    setItems((prev) => prev.map((i) => (i.read_at ? i : { ...i, read_at: now })));
    refreshUnread();
    setBusy("");
  };

  // Which prayers already have attendance (to show "হাজিরা দেওয়া হয়েছে").
  const dates = useMemo(() => [...new Set(items.map((i) => i.meta?.date).filter(Boolean))], [items]);
  useEffect(() => {
    if (!supabase || !user || !dates.length) return;
    supabase.from("prayer_tracking").select("prayer_date,prayer,status").eq("user_id", user.id).in("prayer_date", dates)
      .then(({ data }) => setTracked(Object.fromEntries((data || []).filter((r) => DONE.includes(r.status)).map((r) => [`${r.prayer_date}|${r.prayer}`, r.status]))));
  }, [supabase, user, dates]);

  // Does this phone ring when the site is closed? (push permission + subscription)
  const checkPush = useCallback(async () => {
    if (!pushSupported()) return setPush("unsupported");
    if (Notification.permission === "denied") return setPush("blocked");
    setPush((await currentSubscription()) && Notification.permission === "granted" ? "on" : "off");
  }, []);
  useEffect(() => { checkPush(); }, [checkPush]);

  const enablePush = async () => {
    setBusy("push");
    try {
      await subscribePush(supabase, user.id);
      await supabase.from("notification_preferences").update({ push_enabled: true, push_consent_at: new Date().toISOString() }).eq("user_id", user.id);
      toast.success(L("এই ফোনে নোটিফিকেশন চালু হয়েছে", "Notifications are on for this device"));
    } catch (e) {
      toast.error(e?.message === "blocked" ? L("ব্রাউজার সেটিংসে নোটিফিকেশন Allow করুন", "Allow notifications in browser settings") : L("চালু করা যায়নি", "Could not turn on"));
    }
    setBusy(""); checkPush();
  };
  const sendTest = async () => {
    setBusy("test");
    const { error } = await supabase.functions.invoke("notification-test", { body: { language: lang === "en" ? "en" : "bn" } });
    setBusy("");
    if (error) toast.error(L("এক মিনিট পরে আবার চেষ্টা করুন", "Try again in a minute"));
    else toast.success(L("টেস্ট পাঠানো হয়েছে, কয়েক সেকেন্ডের মধ্যে আসবে", "Test sent, it arrives in a few seconds"));
  };
  const markPrayed = async (n) => {
    const prayer = trackerPrayer(n.meta?.prayer);
    if (!prayer || !n.meta?.date) return;
    setBusy(n.id);
    const { error } = await supabase.from("prayer_tracking")
      .upsert({ user_id: user.id, prayer_date: n.meta.date, prayer, status: "on_time" }, { onConflict: "user_id,prayer_date,prayer" });
    setBusy("");
    if (error) return toast.error(L("সংরক্ষণ করা যায়নি", "Could not save"));
    setTracked((t) => ({ ...t, [`${n.meta.date}|${prayer}`]: "on_time" }));
    window.dispatchEvent(new Event("namaz-tracking-changed"));
    toast.success(L("আলহামদুলিল্লাহ হাজিরা সংরক্ষিত", "Alhamdulillah attendance saved"));
  };

  if (!user) {
    return (
      <div className="py-10 text-center">
        <p className="mb-3">{L("বার্তা দেখতে লগইন করুন", "Log in to see your messages")}</p>
        <Link className="rounded-lg bg-primary px-4 py-2 text-white" to="/namaz/login">{L("লগইন", "Log in")}</Link>
      </div>
    );
  }

  const loc = lang === "en" ? "en-GB" : "bn-BD";
  const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const shortWhen = (iso) => {
    const d = new Date(iso);
    if (dayFmt.format(d) === dayFmt.format(new Date())) return d.toLocaleTimeString(loc, { hour: "numeric", minute: "2-digit", timeZone });
    return d.toLocaleDateString(loc, { day: "numeric", month: "short", timeZone });
  };
  const fullWhen = (iso) => new Date(iso).toLocaleString(loc, { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", timeZone });
  const vias = VIA_LABELS[lang === "en" ? "en" : "bn"];
  const kinds = KIND_LABELS[lang === "en" ? "en" : "bn"];
  const unreadCount = items.filter((i) => !i.read_at && !i.deleted_at).length;
  const siteName = site?.siteName || L("আল আহসান নামাজ পোর্টাল", "Al Ahsan Namaz Portal");
  const logo = site?.logo || "/namaz-icon-192.png";
  const memberId = profile?.member_id;
  const brandBar = (
    <div className="flex items-center gap-3 rounded-2xl bg-primary px-4 py-3 text-white shadow-sm">
      <img src={logo} alt="" className="h-11 w-11 shrink-0 rounded-xl bg-white object-contain p-1" onError={(e) => { e.currentTarget.src = "/namaz-icon-192.png"; }} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-bold leading-tight">{siteName}</p>
        <p className="truncate text-xs opacity-90">{L("নামাজের বার্তা · ইনবক্স", "Prayer messages · Inbox")}</p>
      </div>
      {memberId && (
        <div className="shrink-0 rounded-lg bg-white/15 px-2.5 py-1 text-end">
          <p className="text-[10px] leading-tight opacity-90">{L("আপনার আইডি", "Your ID")}</p>
          <p className="font-mono text-sm font-bold leading-tight">{memberId}</p>
        </div>
      )}
    </div>
  );

  const pushBanner = push !== "on" && push !== "checking" && (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
      <span className="flex-1">
        {push === "blocked" ? L("এই ফোনে নোটিফিকেশন ব্লক করা আছে। ব্রাউজার সেটিংস থেকে Allow করলে সাইট বন্ধ থাকলেও নোটিফিকেশন বাজবে।", "Notifications are blocked here. Allow them in browser settings so they ring even when the site is closed.")
          : push === "unsupported" ? L("এই ব্রাউজারে নোটিফিকেশন বাজবে না। iPhone-এ সাইটটি হোম স্ক্রিনে যোগ করে খুলুন।", "This browser can't ring. On iPhone, add the site to the home screen and open it from there.")
            : L("এই ফোনে নোটিফিকেশন বন্ধ। চালু করলে সাইট বন্ধ থাকলেও (শুধু ইন্টারনেট চালু থাকলে) বার্তা বাজবে ও উপরে ভেসে উঠবে।", "Notifications are off on this device. Turn them on so messages ring and pop up even when the site is closed.")}
      </span>
      {push === "off" && <Button onClick={enablePush} disabled={busy === "push"}>{busy === "push" ? <Spinner /> : L("নোটিফিকেশন চালু করুন", "Turn on")}</Button>}
    </div>
  );

  // ---------- One message, opened (laid out like a branded email) ----------
  if (openId) {
    if (loading) return <div className="py-16 text-center"><Spinner /></div>;
    if (!open) {
      return (
        <div className="space-y-4 py-10 text-center">
          <p>{L("বার্তাটি পাওয়া যায়নি।", "Message not found.")}</p>
          <Link to="/namaz/inbox" className="text-primary underline">{L("ইনবক্সে ফিরে যান", "Back to inbox")}</Link>
        </div>
      );
    }
    const n = open;
    const prayer = trackerPrayer(n.meta?.prayer);
    const done = prayer && n.meta?.date ? tracked[`${n.meta.date}|${prayer}`] : null;
    const actions = (Array.isArray(n.actions) ? n.actions : []).map((a) => ({ ...a, t: actionTarget(a.url) })).filter((a) => a.t);
    const tool = "inline-flex h-9 w-9 items-center justify-center rounded-full text-gray-600 hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-800";
    return (
      <article className="space-y-4">
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => navigate("/namaz/inbox")} className="me-auto inline-flex items-center gap-2 text-sm font-medium text-primary">
            <FaArrowLeft aria-hidden /> {L("ইনবক্স", "Inbox")}
          </button>
          <button type="button" className={tool} title={n.starred_at ? L("তারকা সরান", "Unstar") : L("তারকা দিন", "Star")} aria-label={n.starred_at ? L("তারকা সরান", "Unstar") : L("তারকা দিন", "Star")} onClick={() => act([n.id], n.starred_at ? "unstar" : "star")}>
            {n.starred_at ? <FaStar className="text-primary" /> : <FaRegStar />}
          </button>
          <button type="button" className={tool} title={L("অপঠিত করুন", "Mark unread")} aria-label={L("অপঠিত করুন", "Mark unread")} onClick={() => { act([n.id], "unread"); navigate("/namaz/inbox"); }}><FaEnvelope /></button>
          {n.deleted_at
            ? <button type="button" className={tool} title={L("ফিরিয়ে আনুন", "Restore")} aria-label={L("ফিরিয়ে আনুন", "Restore")} onClick={() => act([n.id], "restore")}><FaUndo /></button>
            : <button type="button" className={tool} title={L("মুছে ফেলুন", "Delete")} aria-label={L("মুছে ফেলুন", "Delete")} onClick={() => { act([n.id], "delete"); navigate("/namaz/inbox"); }}><FaTrash /></button>}
        </div>
        <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900">
          <div className="flex items-center gap-3 bg-primary px-4 py-3 text-white">
            <img src={logo} alt="" className="h-9 w-9 shrink-0 rounded-lg bg-white object-contain p-1" onError={(e) => { e.currentTarget.src = "/namaz-icon-192.png"; }} />
            <p className="min-w-0 flex-1 truncate font-semibold">{siteName}</p>
            <KindIcon n={n} size="h-9 w-9 !bg-white/15 !text-white" />
          </div>
          <div className="space-y-4 p-4 sm:p-6">
            <header className="space-y-2 border-b border-gray-100 pb-3 dark:border-slate-700">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white sm:text-2xl">{n.title}</h2>
              <p className="text-sm text-gray-500 dark:text-slate-400">{fullWhen(n.created_at)}{memberId ? ` · ${L("প্রাপক", "To")}: ${memberId}` : ""}</p>
              <div className="flex flex-wrap gap-1.5 text-xs">
                {kinds[n.kind] && <span className="rounded bg-primary/10 px-2 py-0.5 font-medium text-primary">{kinds[n.kind]}</span>}
                {(n.via || []).map((v) => vias[v] && <span key={v} className="rounded bg-gray-100 px-2 py-0.5 text-gray-600 dark:bg-slate-700 dark:text-slate-300">{vias[v]}</span>)}
              </div>
            </header>
            {n.body && <div className="whitespace-pre-line text-base leading-relaxed text-gray-800 dark:text-slate-100">{n.body}</div>}
            {(actions.length > 0 || (prayer && n.meta?.date && !hasPrayedAction(n))) && (
              <div className="flex flex-wrap gap-2 pt-2">
                {actions.map((a, i) => a.t.internal
                  ? <Link key={i} to={a.t.href} className="rounded-lg border border-primary/40 px-4 py-2 text-sm font-medium text-primary hover:bg-primary/10">{a.label}</Link>
                  : <a key={i} href={a.t.href} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-primary/40 px-4 py-2 text-sm font-medium text-primary hover:bg-primary/10">{a.label}</a>)}
                {prayer && n.meta?.date && !hasPrayedAction(n) && (done
                  ? <span className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-4 py-2 text-sm font-medium text-primary dark:bg-slate-800"><FiCheckSquare aria-hidden />{L("হাজিরা দেওয়া হয়েছে", "Attendance given")}</span>
                  : <button type="button" disabled={busy === n.id} onClick={() => markPrayed(n)}
                    className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60">{L("নামাজ পড়েছি (হাজিরা)", "I prayed (attendance)")}</button>)}
              </div>
            )}
          </div>
          <footer className="border-t border-gray-100 bg-gray-50 px-4 py-3 text-xs text-gray-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
            {siteName} · {L("এই বার্তাটি আপনার আইডির ইনবক্সে সংরক্ষিত।", "This message is kept in your ID's inbox.")}{" "}
            <Link to="/namaz/notifications" className="text-primary underline">{L("রিমাইন্ডার সেটিংস", "Reminder settings")}</Link>
          </footer>
        </div>
      </article>
    );
  }

  // ---------- Message list ----------
  const counts = {
    all: items.filter((i) => !i.deleted_at).length, unread: unreadCount,
    starred: items.filter((i) => i.starred_at && !i.deleted_at).length, trash: items.filter((i) => i.deleted_at).length,
  };
  const allPicked = list.length > 0 && picked.length === list.length;
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const emptyText = {
    all: L("এখনো কোনো বার্তা নেই। নামাজের সময় হলে বার্তা এখানে সঙ্গে সঙ্গে চলে আসবে।", "No messages yet. They arrive here instantly at prayer time."),
    unread: L("সব বার্তা পড়া হয়েছে।", "You're all caught up."),
    starred: L("তারকা দেওয়া বার্তা নেই। গুরুত্বপূর্ণ বার্তায় তারকা চিহ্ন চাপুন।", "No starred messages. Tap the star on important ones."),
    trash: L("ট্র্যাশ খালি।", "Trash is empty."),
  }[folder];
  const FOLDER_META = {
    all: [FiInbox, L("ইনবক্স", "Inbox")], unread: [FiMail, L("অপঠিত", "Unread")],
    starred: [FiStar, L("তারকা", "Starred")], trash: [FiTrash2, L("ট্র্যাশ", "Trash")],
  };
  const CAT_LABEL = { all: L("সব", "All"), prayer: L("নামাজ", "Prayer"), attendance: L("হাজিরা", "Attendance"), report: L("প্রতিবেদন", "Reports"), admin: L("ঘোষণা", "Notices") };
  const num = (x) => (lang === "en" ? String(x) : x.toLocaleString("bn-BD"));
  return (
    <div className="space-y-4">
      {brandBar}
      {pushBanner}
      <div className="lg:grid lg:grid-cols-[210px_1fr] lg:gap-4">
        <aside className="mb-3 space-y-3 lg:mb-0">
          <nav className="flex gap-1 overflow-x-auto lg:flex-col" aria-label={L("ফোল্ডার", "Folders")}>
            {INBOX_FOLDERS.map((f) => {
              const [Icon, label] = FOLDER_META[f];
              return (
                <button key={f} type="button" onClick={() => setFolder(f)} aria-pressed={folder === f}
                  className={`flex items-center gap-3 whitespace-nowrap rounded-full px-4 py-2 text-sm lg:rounded-e-full lg:rounded-s-none ${folder === f ? "bg-primary/15 font-semibold text-primary" : "text-gray-700 hover:bg-gray-100 dark:text-slate-200 dark:hover:bg-slate-800"}`}>
                  <Icon aria-hidden /> <span className="flex-1 text-start">{label}</span>
                  {counts[f] > 0 && <span className="text-xs">{num(counts[f])}</span>}
                </button>
              );
            })}
          </nav>
          <div className="hidden space-y-2 lg:block">
            {unreadCount > 0 && <Button variant="outline" className="w-full" onClick={markAllRead} disabled={busy === "all"}><FaCheckDouble aria-hidden /> {L("সব পড়া হয়েছে", "Mark all read")}</Button>}
            <Button variant="ghost" className="w-full" onClick={sendTest} disabled={busy === "test"}>{busy === "test" ? <Spinner /> : L("টেস্ট বার্তা", "Test message")}</Button>
          </div>
        </aside>
        <section className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-[200px] flex-1">
              <FiSearch aria-hidden className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={L("বার্তায় খুঁজুন", "Search messages")}
                className="w-full rounded-full border border-gray-200 bg-gray-50 py-2 pe-4 ps-9 text-sm focus:border-primary focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800" />
            </label>
            <div className="flex gap-2 lg:hidden">
              {unreadCount > 0 && <Button variant="outline" onClick={markAllRead} disabled={busy === "all"}><FaCheckDouble aria-hidden /> {L("সব পড়া", "All read")}</Button>}
            </div>
          </div>
          <div className="flex gap-1 overflow-x-auto border-b border-gray-200 dark:border-slate-700" role="tablist">
            {["all", ...INBOX_CATEGORIES].map((c) => (
              <button key={c} type="button" role="tab" aria-selected={cat === c} onClick={() => setCat(c)}
                className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm ${cat === c ? "border-primary font-semibold text-primary" : "border-transparent text-gray-600 hover:text-gray-900 dark:text-slate-300"}`}>
                {CAT_LABEL[c]}
              </button>
            ))}
          </div>
      <div className="overflow-hidden rounded-xl border border-gray-200 dark:border-slate-700" aria-live="polite">
        {list.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 bg-gray-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 sm:px-4">
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" className="checkbox checkbox-sm" checked={allPicked} onChange={() => setPicked(allPicked ? [] : list.map((i) => i.id))} aria-label={L("সব বাছাই", "Select all")} />
              {picked.length > 0 ? L(`${picked.length.toLocaleString("bn-BD")}টি বাছাই`, `${picked.length} selected`) : L("সব বাছাই", "Select all")}
            </label>
            {picked.length > 0 && (
              <span className="ms-auto flex flex-wrap gap-1">
                {folder === "trash"
                  ? <Button variant="outline" onClick={() => act(picked, "restore")}><FaUndo aria-hidden /> {L("ফিরিয়ে আনুন", "Restore")}</Button>
                  : <>
                    <Button variant="outline" onClick={() => act(picked, "read")}><FaCheckDouble aria-hidden /> {L("পড়া", "Read")}</Button>
                    <Button variant="outline" onClick={() => act(picked, "star")}><FaStar aria-hidden /> {L("তারকা", "Star")}</Button>
                    <Button variant="outline" onClick={() => act(picked, "delete")}><FaTrash aria-hidden /> {L("মুছুন", "Delete")}</Button>
                  </>}
              </span>
            )}
          </div>
        )}
        {loading ? <div className="py-10 text-center"><Spinner /></div> : list.length === 0 ? (
          <p className="p-8 text-center text-sm text-gray-600 dark:text-slate-300">{q ? L("এই লেখায় কোনো বার্তা পাওয়া যায়নি।", "No messages match.") : emptyText}</p>
        ) : (
          <ul className="divide-y divide-gray-200 dark:divide-slate-700">
            {list.map((n) => {
              const unread = !n.read_at;
              return (
                <li key={n.id} className={`flex items-start gap-2 px-2 py-3 sm:px-3 ${unread ? "bg-primary/5" : "bg-white dark:bg-slate-900"}`}>
                  <span className="flex flex-col items-center gap-2 pt-1">
                    <input type="checkbox" className="checkbox checkbox-sm" checked={picked.includes(n.id)} onChange={() => toggle(n.id)} aria-label={L("বাছাই", "Select")} />
                    <button type="button" onClick={() => act([n.id], n.starred_at ? "unstar" : "star")} aria-label={n.starred_at ? L("তারকা সরান", "Unstar") : L("তারকা দিন", "Star")}>
                      {n.starred_at ? <FaStar className="text-primary" /> : <FaRegStar className="text-gray-400" />}
                    </button>
                  </span>
                  <Link to={`/namaz/inbox/${n.id}`} className="flex min-w-0 flex-1 items-start gap-3 rounded-lg px-1 transition hover:bg-gray-50 dark:hover:bg-slate-800">
                    <KindIcon n={n} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline gap-2">
                        <span className={`min-w-0 flex-1 truncate ${unread ? "font-bold text-gray-900 dark:text-white" : "text-gray-800 dark:text-slate-200"}`}>{n.title}</span>
                        <span className={`shrink-0 text-xs ${unread ? "font-semibold text-primary" : "text-gray-500 dark:text-slate-400"}`}>{shortWhen(n.created_at)}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-sm text-gray-600 dark:text-slate-400">
                          {kinds[n.kind] && <span className="font-medium text-primary">{kinds[n.kind]} · </span>}{n.body}
                        </span>
                        {unread && <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-primary" aria-label={L("নতুন", "New")} />}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {folder === "trash" && counts.trash > 0 && <p className="text-xs text-gray-500">{L("ট্র্যাশের বার্তা আর কোনো তালিকায় দেখাবে না; চাইলে ফিরিয়ে আনতে পারবেন।", "Messages in trash stay hidden everywhere else; you can restore them.")}</p>}
        </section>
      </div>
    </div>
  );
};
export default Inbox;
