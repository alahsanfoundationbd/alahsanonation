/* eslint-disable react/prop-types */
// "আমার ড্যাশবোর্ড": completely private. Your progress rate, full-day streak,
// your position among all users (only your own; nobody else is shown), weekly and
// monthly summaries, which prayer needs more care, every message the engine
// sent you, and optional sharing with a parent or friend, only with your consent.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import { FiAward, FiBell, FiCheckCircle, FiEye, FiFileText, FiTrendingUp, FiUserPlus } from "react-icons/fi";
import { useNamaz } from "../context/NamazContext";
import { Button, Card, Notice, SectionTitle, Spinner, inputCls } from "../components/ui";
import { BRAIN_PRAYERS, learnProfile, periodSummary, rankLabel, streaks } from "../lib/brain";
import { addDays } from "../lib/prayer";
import { prayerLabel, todayIn } from "../lib/format";
import { localNumber } from "../i18n";

const COLORS = { on_time: "bg-blue-600", jamaat: "bg-blue-900", late: "bg-blue-400", qada: "bg-slate-400", missed: "bg-red-300" };
const STATUS = { on_time: ["সময়মতো", "On time"], jamaat: ["জামাতে", "In jamaat"], late: ["দেরিতে", "Late"], qada: ["কাজা", "Qada"], missed: ["ছুটে গেছে", "Missed"] };
const KIND = {
  brain_step: ["নামাজের আহ্বান", "Prayer call"], brain_ask: ["হাজিরার প্রশ্ন", "Attendance question"], brain_last_call: ["শেষ সতর্কতা", "Last call"],
  brain_missed: ["ছুটে যাওয়া নামাজ", "Missed prayer"], brain_report: ["প্রতিবেদন", "Report"], attendance: ["হাজিরা", "Attendance"],
  attendance_reply: ["হাজিরার উত্তর", "Attendance reply"], rule_reminder: ["রিমাইন্ডার", "Reminder"], announcement: ["ঘোষণা", "Announcement"],
  sehri: ["সেহরি", "Sehri"], iftar: ["ইফতার", "Iftar"], test: ["পরীক্ষা", "Test"],
};
const STAGE = { approach: ["সময় হয়ে আসছে", "Approaching"], start: ["ওয়াক্ত শুরু", "Waqt start"], prepare: ["প্রস্তুতি", "Prepare"], adhan: ["আজান", "Adhan"], remind: ["স্মরণ", "Reminder"], urgent: ["শেষ সতর্কতা", "Hurry"], jamaat: ["জামাত", "Jamaat"], week: ["সাপ্তাহিক", "Weekly"], month: ["মাসিক", "Monthly"] };
const CH = { push: ["ফোন", "Phone"], email: ["জিমেইল", "Gmail"], in_app: ["ইনবক্স", "Inbox"] };
const ST = { sent: ["পৌঁছেছে", "Delivered"], pending: ["অপেক্ষায়", "Waiting"], retry: ["আবার চেষ্টা", "Retrying"], processing: ["যাচ্ছে", "Sending"], failed: ["যায়নি", "Failed"], cancelled: ["থামানো", "Stopped"], skipped: ["বাদ", "Skipped"] };

function Stat({ icon: Icon, label, value, sub }) {
  return (
    <Card className="!p-4">
      <p className="flex items-center gap-1.5 text-sm text-gray-500 dark:text-slate-400"><Icon aria-hidden className="text-primary" />{label}</p>
      <p className="mt-1 text-3xl font-bold text-primary">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-gray-500 dark:text-slate-400">{sub}</p>}
    </Card>
  );
}

function Grid({ rows, today, days = 30, lang }) {
  const by = useMemo(() => Object.fromEntries((rows || []).map((r) => [`${r.prayer_date}:${r.prayer}`, r.status])), [rows]);
  const dates = Array.from({ length: days }, (_, i) => addDays(today, i - days + 1));
  return (
    <div className="overflow-x-auto">
      <table className="text-xs">
        <tbody>
          {BRAIN_PRAYERS.map((p) => (
            <tr key={p}>
              <th className="pe-2 text-start font-normal text-gray-500">{prayerLabel(p, lang)}</th>
              {dates.map((d) => {
                const s = by[`${d}:${p}`];
                return <td key={d} className="p-[2px]"><span title={`${d}: ${s ? STATUS[s][lang === "en" ? 1 : 0] : "—"}`} className={`block h-4 w-4 rounded-sm ${s ? COLORS[s] : "bg-gray-100 dark:bg-slate-700"}`} /></td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 flex flex-wrap gap-3 text-xs text-gray-500">
        {Object.keys(COLORS).map((k) => <span key={k} className="inline-flex items-center gap-1"><span className={`h-3 w-3 rounded-sm ${COLORS[k]}`} />{STATUS[k][lang === "en" ? 1 : 0]}</span>)}
      </div>
    </div>
  );
}

function Guardian({ L, lang, today }) {
  const { supabase, profile } = useNamaz();
  const [links, setLinks] = useState(null);
  const [id, setId] = useState("");
  const [view, setView] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("guardian_list");
    if (error) return toast.error(error.message);
    setLinks(data || []);
  }, [supabase]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (links && window.location.hash === "#guardian") document.getElementById("guardian")?.scrollIntoView({ behavior: "smooth" }); }, [links]);
  const call = async (fn, args, ok) => {
    setBusy(true);
    const { error } = await supabase.rpc(fn, args);
    setBusy(false);
    if (error) return toast.error(error.message);
    if (ok) toast.success(ok);
    load();
  };
  const invite = (e) => { e.preventDefault(); if (id.trim()) call("guardian_invite", { _member_id: id.trim() }, L("অনুরোধ পাঠানো হয়েছে। তিনি গ্রহণ করলে আপনার অগ্রগতি দেখতে পাবেন।", "Request sent. They will see your progress once they accept.")).then(() => setId("")); };
  const open = async (l) => {
    const { data, error } = await supabase.rpc("guardian_progress", { _link: l.id, _from: addDays(today, -29), _to: today });
    if (error) return toast.error(error.message);
    setView({ link: l, rows: data || [] });
  };
  const shared = (links || []).filter((l) => l.direction === "shared_with");
  const canView = (links || []).filter((l) => l.direction === "can_view");
  return (
    <Card id="guardian">
      <SectionTitle><span className="inline-flex items-center gap-2"><FiEye aria-hidden />{L("অভিভাবক বা বন্ধু", "Parent or friend")}</span></SectionTitle>
      <p className="mb-3 text-sm text-gray-600 dark:text-slate-300">{L("ঐচ্ছিক। আপনি চাইলে কাছের কাউকে আপনার নামাজের অগ্রগতি দেখার অনুমতি দিতে পারেন। তিনি শুধু আপনার হাজিরা দেখবেন, আর কিছু নয়। যেকোনো সময় বন্ধ করা যায়।", "Optional. You may let someone close see your prayer progress. They see only your attendance marks, nothing else. You can stop it any time.")}</p>
      <form onSubmit={invite} className="flex flex-wrap gap-2">
        <input className={`${inputCls} max-w-xs font-mono`} placeholder="AA-000123" value={id} onChange={(e) => setId(e.target.value)} aria-label={L("তার আইডি", "Their ID")} />
        <Button type="submit" variant="outline" disabled={busy || !id.trim()}><FiUserPlus aria-hidden />{L("অনুমতি দিন", "Share")}</Button>
      </form>
      {profile?.member_id && <p className="mt-1 text-xs text-gray-500">{L("আপনার আইডি", "Your ID")}: <span className="font-mono text-primary">{profile.member_id}</span></p>}
      {!links ? <Spinner /> : (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div>
            <p className="mb-1 text-sm font-semibold">{L("যারা আমার অগ্রগতি দেখতে পারেন", "Who can see my progress")}</p>
            {!shared.length && <p className="text-sm text-gray-500">{L("কেউ নেই", "Nobody")}</p>}
            <ul className="space-y-1">{shared.map((l) => (
              <li key={l.id} className="flex items-center gap-2 text-sm">
                <span className="flex-1">{l.other_name || l.other_member_id} <span className="text-xs text-gray-500">{l.status === "pending" ? L("(অপেক্ষায়)", "(pending)") : ""}</span></span>
                <Button variant="ghost" className="!min-h-0 !px-2 !py-1 text-xs" disabled={busy} onClick={() => call("guardian_revoke", { _id: l.id }, L("বন্ধ করা হয়েছে", "Stopped"))}>{L("বন্ধ করুন", "Stop")}</Button>
              </li>
            ))}</ul>
          </div>
          <div>
            <p className="mb-1 text-sm font-semibold">{L("যাদের অগ্রগতি আমি দেখতে পারি", "Whose progress I can see")}</p>
            {!canView.length && <p className="text-sm text-gray-500">{L("কেউ নেই", "Nobody")}</p>}
            <ul className="space-y-1">{canView.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="flex-1">{l.other_name || l.other_member_id}</span>
                {l.status === "pending" ? (
                  <>
                    <Button className="!min-h-0 !px-2 !py-1 text-xs" disabled={busy} onClick={() => call("guardian_respond", { _id: l.id, _accept: true }, L("গ্রহণ করেছেন", "Accepted"))}>{L("গ্রহণ", "Accept")}</Button>
                    <Button variant="ghost" className="!min-h-0 !px-2 !py-1 text-xs" disabled={busy} onClick={() => call("guardian_respond", { _id: l.id, _accept: false })}>{L("না", "Decline")}</Button>
                  </>
                ) : (
                  <>
                    <Button variant="outline" className="!min-h-0 !px-2 !py-1 text-xs" onClick={() => open(l)}>{L("দেখুন", "View")}</Button>
                    <Button variant="ghost" className="!min-h-0 !px-2 !py-1 text-xs" disabled={busy} onClick={() => call("guardian_revoke", { _id: l.id })}>{L("সরান", "Remove")}</Button>
                  </>
                )}
              </li>
            ))}</ul>
          </div>
        </div>
      )}
      {view && (
        <div className="mt-4 rounded-xl border border-gray-200 p-3 dark:border-slate-700">
          <div className="mb-2 flex items-center gap-2">
            <p className="flex-1 font-semibold">{view.link.other_name || view.link.other_member_id}: {L("গত ৩০ দিন", "last 30 days")}</p>
            <Button variant="ghost" className="!min-h-0 !py-1 text-xs" onClick={() => setView(null)}>{L("বন্ধ", "Close")}</Button>
          </div>
          {(() => { const s = periodSummary(view.rows, { from: addDays(today, -29), to: today }); return <p className="mb-2 text-sm">{L(`${localNumber(s.expected, lang)} ওয়াক্তের মধ্যে ${localNumber(s.prayed, lang)} ওয়াক্ত (${localNumber(s.rate, lang)}%), জামাতে ${localNumber(s.jamaat, lang)}।`, `${s.prayed} of ${s.expected} prayers (${s.rate}%), ${s.jamaat} in jamaat.`)}</p>; })()}
          <Grid rows={view.rows} today={today} lang={lang} />
          <p className="mt-2 text-xs text-gray-500">{L("উৎসাহ দিন, ভর্ৎসনা নয়। কোমল কথাই মানুষকে এগিয়ে নেয়।", "Encourage, don't scold. Gentle words help people grow.")}</p>
        </div>
      )}
    </Card>
  );
}

function History({ L, lang }) {
  const { supabase } = useNamaz();
  const [rows, setRows] = useState(null);
  const [more, setMore] = useState(true);
  const load = useCallback(async (before = null) => {
    const { data, error } = await supabase.rpc("my_notification_history", { _limit: 60, _before: before });
    if (error) return toast.error(error.message);
    setRows((r) => (before ? [...(r || []), ...(data || [])] : data || []));
    setMore((data || []).length === 60);
  }, [supabase]);
  useEffect(() => { load(); }, [load]);
  const i = lang === "en" ? 1 : 0;
  const when = (d) => new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "bn-BD", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(d));
  return (
    <Card>
      <SectionTitle><span className="inline-flex items-center gap-2"><FiBell aria-hidden />{L("কখন কী বার্তা গেছে", "Messages sent to you")}</span></SectionTitle>
      {!rows ? <Spinner /> : !rows.length ? <p className="text-sm text-gray-500">{L("এখনো কোনো বার্তা যায়নি।", "No messages yet.")}</p> : (
        <ul className="divide-y divide-gray-100 text-sm dark:divide-slate-700">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1.5">
              <span className="w-32 shrink-0 tabular-nums text-gray-500">{when(r.sent_at || r.scheduled_at)}</span>
              <span className="min-w-0 flex-1">
                {(KIND[r.kind] || [r.kind, r.kind])[i]}{r.prayer ? ` · ${prayerLabel(r.prayer, lang)}` : ""}{r.stage && STAGE[r.stage] ? ` · ${STAGE[r.stage][i]}` : ""}
                {r.step && r.total ? <span className="text-xs text-gray-500"> ({localNumber(r.step, lang)}/{localNumber(r.total, lang)})</span> : null}
                {r.note && <span className="block text-xs text-gray-500">{r.note}</span>}
              </span>
              <span className="text-xs text-gray-500">{(CH[r.channel] || [r.channel, r.channel])[i]}</span>
              <span className={`rounded px-1.5 py-0.5 text-xs ${r.status === "sent" ? "bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-200" : "bg-gray-100 text-gray-600 dark:bg-slate-700 dark:text-slate-300"}`}>{(ST[r.status] || [r.status, r.status])[i]}</span>
            </li>
          ))}
        </ul>
      )}
      {rows && more && <Button variant="ghost" className="mt-2" onClick={() => load(rows[rows.length - 1].scheduled_at)}>{L("আরও দেখুন", "Show more")}</Button>}
    </Card>
  );
}

const Dashboard = () => {
  const { lang, user, supabase, timeZone } = useNamaz();
  const L = (bn, en) => (lang === "en" ? en : bn);
  const n = (x) => localNumber(x ?? 0, lang);
  const today = todayIn(timeZone);
  const [rows, setRows] = useState(null);
  const [rank, setRank] = useState(null);

  useEffect(() => {
    if (!supabase || !user) return;
    supabase.from("prayer_tracking").select("prayer_date,prayer,status").eq("user_id", user.id).gte("prayer_date", addDays(today, -120)).lte("prayer_date", today)
      .then(({ data }) => setRows(data || []));
    supabase.rpc("my_rank").then(({ data }) => setRank(data || null));
  }, [supabase, user, today]);

  if (!user) return <Notice tone="blue" action={<Link className="rounded-lg bg-primary px-3 py-1.5 text-sm text-white" to="/namaz/login">{L("লগইন", "Sign in")}</Link>}>{L("নিজের ড্যাশবোর্ড দেখতে লগইন করুন।", "Sign in to see your dashboard.")}</Notice>;
  if (!rows) return <div className="py-16 text-center"><Spinner /></div>;

  const todayDone = rows.filter((r) => r.prayer_date === today && ["on_time", "late", "jamaat"].includes(r.status)).length;
  const w = periodSummary(rows, { from: addDays(today, -6), to: today });
  const m = periodSummary(rows, { from: `${today.slice(0, 7)}-01`, to: today });
  const m30 = periodSummary(rows, { from: addDays(today, -29), to: today });
  const st = streaks(rows, today);
  const prof = learnProfile(rows, { today });
  const weakest = prof.weak[0];
  const best = BRAIN_PRAYERS.filter((p) => prof.prayers[p].rate !== null).sort((a, b) => prof.prayers[b].rate - prof.prayers[a].rate)[0];

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex-1 text-xl font-bold">{L("আমার ড্যাশবোর্ড", "My dashboard")}</h2>
        <span className="text-xs text-gray-500">{L("শুধু আপনি দেখতে পান", "Only you can see this")}</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={FiCheckCircle} label={L("আজ", "Today")} value={`${n(todayDone)}/${n(5)}`} sub={todayDone === 5 ? L("আলহামদুলিল্লাহ, আজ পূর্ণ", "Alhamdulillah, a full day") : L("হাজিরা দিতে ট্র্যাকার খুলুন", "Open the tracker to mark")} />
        <Stat icon={FiTrendingUp} label={L("গত ৩০ দিনের হার", "Last 30 days")} value={`${n(m30.rate)}%`} sub={L(`${n(m30.prayed)}/${n(m30.expected)} ওয়াক্ত, জামাতে ${n(m30.jamaat)}`, `${m30.prayed}/${m30.expected}, ${m30.jamaat} in jamaat`)} />
        <Stat icon={FiAward} label={L("টানা পূর্ণ দিন", "Full-day streak")} value={n(st.current)} sub={L(`সর্বোচ্চ ${n(st.best)} দিন`, `Best ${st.best} days`)} />
        <Stat icon={FiTrendingUp} label={L("আমার র‍্যাংকিং", "My ranking")} value={rank?.position ? rankLabel(rank.position, rank.total, lang) : "—"} sub={rank?.position ? L(`${n(rank.total)} জনের মধ্যে ${n(rank.position)} নম্বরে`, `${rank.position} of ${rank.total}`) : L("হাজিরা দিলে র‍্যাংকিং দেখা যাবে", "Mark prayers to get a ranking")} />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <SectionTitle>{L("এই সপ্তাহ (গত ৭ দিন)", "This week (last 7 days)")}</SectionTitle>
          <p className="text-3xl font-bold text-primary">{n(w.rate)}%</p>
          <p className="text-sm text-gray-600 dark:text-slate-300">{L(`${n(w.expected)} ওয়াক্তের মধ্যে ${n(w.prayed)} ওয়াক্ত, জামাতে ${n(w.jamaat)}, কাজা ${n(w.qada)}।`, `${w.prayed} of ${w.expected}, ${w.jamaat} in jamaat, ${w.qada} qada.`)}</p>
        </Card>
        <Card>
          <SectionTitle>{L("এই মাস", "This month")}</SectionTitle>
          <p className="text-3xl font-bold text-primary">{n(m.rate)}%</p>
          <p className="text-sm text-gray-600 dark:text-slate-300">{L(`${n(m.expected)} ওয়াক্তের মধ্যে ${n(m.prayed)} ওয়াক্ত, জামাতে ${n(m.jamaat)}, চিহ্ন নেই ${n(m.unmarked)}।`, `${m.prayed} of ${m.expected}, ${m.jamaat} in jamaat, ${m.unmarked} unmarked.`)}</p>
        </Card>
      </div>

      <Card>
        <SectionTitle right={<span className="flex gap-2"><Link className="text-sm text-primary underline" to="/namaz/tracker">{L("হাজিরা দিন", "Mark prayers")}</Link><Link className="inline-flex items-center gap-1 text-sm text-primary underline" to="/namaz/report"><FiFileText aria-hidden />{L("পিডিএফ রিপোর্ট", "PDF report")}</Link></span>}>
          {L("গত ৩০ দিন", "Last 30 days")}
        </SectionTitle>
        <Grid rows={rows} today={today} lang={lang} />
        <p className="mt-3 text-sm text-gray-700 dark:text-slate-200">
          {weakest
            ? L(`${prayerLabel(weakest, lang)} ওয়াক্তে একটু বেশি যত্ন দরকার। এই ওয়াক্তে আপনাকে আরও কয়েকবার মনে করানো হবে, ইনশাআল্লাহ।`, `${prayerLabel(weakest, lang)} needs a little more care. You'll get a few extra reminders for it, in sha Allah.`)
            : best ? L(`মাশাআল্লাহ, ${prayerLabel(best, lang)} ওয়াক্তে আপনি সবচেয়ে নিয়মিত।`, `MashaAllah, you are most regular at ${prayerLabel(best, lang)}.`) : L("হাজিরা দিলে এখানে আপনার অগ্রগতি দেখা যাবে।", "Mark your prayers to see your progress here.")}
        </p>
      </Card>

      <History L={L} lang={lang} />
      <Guardian L={L} lang={lang} today={today} />
    </>
  );
};

export default Dashboard;
