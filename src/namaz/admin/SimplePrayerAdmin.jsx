/* eslint-disable react-refresh/only-export-components */
// Super admin → one simple page per prayer (ফজর, যোহর, আসর, মাগরিব, এশা).
// The admin only picks a few dropdowns; the engine (scheduler + dispatcher)
// sends every message on time to each user's own ID (bell inbox), rings their
// phone when notifications are on, and sends Gmail only at important moments.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import toast from "react-hot-toast";
import { FiBell, FiCpu, FiMail, FiSend } from "react-icons/fi";
import { useNamaz } from "../context/NamazContext";
import { Button, Card, Field, Notice, SectionTitle, Spinner, Toggle, inputCls } from "../components/ui";
import { computeDay } from "../lib/prayer";
import { adhanTimesForDay, jamaatTimesForDay, mosqueForDate } from "../lib/jamaat";
import { SIMPLE_COUNTS, untilJamaatOffsets } from "../lib/rules";
import { fromFriendly, toFriendly } from "../lib/placeholders";
import { SECTION_BN, bnNum } from "./labels";
import { TZ, callAdmin, clock } from "./NotifyAdmin";
import { STAGE_BN, previewSteps, useBrainSettings } from "./brainHelpers";
import { MAX_STEPS } from "../lib/brain";
import { ADHAN_OPTIONS, EMAIL_BEFORE_OPTIONS, EMAIL_MISSED_OPTIONS, SIMPLE_PRAYERS, planSimpleSave, readSimple } from "./simplePrayer";

const ADHAN_LABEL = { first: "প্রথম নোটিফিকেশনে (ওয়াক্ত শুরুতে)", all: "প্রতিটি নোটিফিকেশনে", none: "বাজবে না (শুধু নোটিফিকেশনের শব্দ)" };
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());

/** Today's waqt and jamaat times (default location, default mosque + jamaat calendar). */
export function useTodayPlan() {
  const { supabase, platform } = useNamaz();
  const [mosque, setMosque] = useState(undefined);
  const [cal, setCal] = useState([]);
  useEffect(() => {
    if (!supabase) return;
    supabase.from("mosques").select("id,name,jamaat_times,adhan_times,is_default").eq("is_active", true).then(({ data }) => {
      setMosque((data || []).find((m) => m.is_default) || (data || [])[0] || null);
    });
    supabase.from("mosque_jamaat_calendar").select("mosque_id,jamaat_date,jamaat_times,adhan_times,note").eq("jamaat_date", today())
      .then(({ data }) => setCal(data || []));
  }, [supabase]);
  return useMemo(() => {
    const loc = platform?.default_location || { latitude: 23.8103, longitude: 90.4125, timezone: TZ };
    const date = today();
    try {
      const times = computeDay({ latitude: loc.latitude, longitude: loc.longitude, date, timeZone: TZ, settings: platform?.default_calculation || {}, overrides: [] });
      const [y, m, d] = date.split("-").map(Number);
      const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
      const dayMosque = mosque ? mosqueForDate(mosque, cal, date) : null;
      const jt = dayMosque ? jamaatTimesForDay({ times, date, timeZone: TZ, weekday, custom: {}, mosque: dayMosque }) : {};
      const adhan = adhanTimesForDay({ times, date, timeZone: TZ, weekday, mosque: dayMosque, jamaatTimes: jt });
      return { loading: mosque === undefined, times, jamaat: jt, adhan, mosque, fromCalendar: cal.some((c) => c.mosque_id === mosque?.id) };
    } catch { return { loading: mosque === undefined, times: {}, jamaat: {}, mosque }; }
  }, [platform, mosque, cal]);
}

export function SimpleOverview() {
  const { supabase } = useNamaz();
  const plan = useTodayPlan();
  const [rules, setRules] = useState([]);
  useEffect(() => { supabase.from("notification_rules").select("prayer,simple_key,is_active,repeat_count,offset_minutes").then(({ data }) => setRules(data || [])); }, [supabase]);
  return (
    <Card>
      <SectionTitle>আজকের নামাজ ও নোটিফিকেশন</SectionTitle>
      {!plan.loading && !plan.mosque && (
        <Notice action={<Link className="underline" to="/namaz/admin/calendar/jamaat">মসজিদ যোগ করুন</Link>}>কোনো মসজিদ নেই, তাই জামাতের সময় জানা নেই। নোটিফিকেশন ৫ মিনিট পরপর যাবে।</Notice>
      )}
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[520px] text-sm">
          <thead><tr className="text-start text-xs text-gray-500"><th className="p-2 text-start">নামাজ</th><th className="p-2 text-start">ওয়াক্ত শুরু</th><th className="p-2 text-start">জামাত</th><th className="p-2 text-start">নোটিফিকেশন</th><th className="p-2 text-start">জিমেইল</th></tr></thead>
          <tbody>
            {SIMPLE_PRAYERS.map((p) => {
              const s = readSimple(p, rules.filter((r) => r.prayer === p));
              const has = rules.some((r) => r.prayer === p && r.simple_key);
              return (
                <tr key={p} className="border-t border-gray-100 dark:border-slate-700">
                  <td className="p-2 font-semibold"><Link className="text-primary hover:underline" to={`/namaz/admin/prayer/${p}`}>{SECTION_BN[p]}</Link></td>
                  <td className="p-2">{clock(plan.times?.[p])}</td>
                  <td className="p-2">{plan.jamaat?.[p] ? clock(plan.jamaat[p]) : "—"}</td>
                  <td className="p-2">{!has ? <span className="text-amber-700">সেট করা হয়নি</span> : s.push_on ? `${bnNum(s.count)} বার` : "বন্ধ"}</td>
                  <td className="p-2 text-xs">{!has ? "—" : [s.email_before ? `জামাতের ${bnNum(s.email_before)} মি. আগে` : null, s.email_missed ? `না পড়লে ${bnNum(s.email_missed)} মি. পরে` : null].filter(Boolean).join(" · ") || "বন্ধ"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-gray-500">সব কাজ পেছনের ইঞ্জিন নিজে করে: প্রতি ১০ মিনিটে আগামী কয়েক ঘণ্টার মেসেজ সাজায়, প্রতি ১০ সেকেন্ডে কয়েক সেকেন্ড আগে তুলে নিয়ে ঠিক সময়ে পাঠায়। প্রত্যেক মেসেজ ব্যবহারকারীর নিজের আইডির ইনবক্সে জমা থাকে, ফোন বন্ধ থাকলেও।</p>
    </Card>
  );
}

const SimplePrayerAdmin = () => {
  const { prayer } = useParams();
  const { supabase, user } = useNamaz();
  const plan = useTodayPlan();
  const [rules, setRules] = useState(null);
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState("");
  const [showText, setShowText] = useState(false);
  const { brain, save: saveBrain } = useBrainSettings();
  const valid = SIMPLE_PRAYERS.includes(prayer);

  const load = useCallback(async () => {
    if (!valid) return;
    const { data, error } = await supabase.from("notification_rules").select("*").eq("prayer", prayer);
    if (error) return toast.error(error.message);
    setRules(data || []);
    const s = readSimple(prayer, data || []);
    setF({ ...s, title: toFriendly(s.title), body: toFriendly(s.body) });
  }, [supabase, prayer, valid]);
  useEffect(() => { setRules(null); setF(null); load(); }, [load]);

  if (!valid) return <Navigate to="/namaz/admin/prayer/fajr" replace />;
  if (!rules || !f || !brain) return <div className="py-16 text-center"><Spinner /></div>;

  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const name = SECTION_BN[prayer];
  const waqt = plan.times?.[prayer] || null;
  const jamaat = plan.jamaat?.[prayer] || null;
  const gap = waqt && jamaat && jamaat > waqt ? (jamaat - waqt) / 60000 : null;
  const sendTimes = waqt ? untilJamaatOffsets(f.count, gap, 5).map((m) => clock(new Date(waqt.getTime() + m * 60000))) : [];
  const others = rules.filter((r) => !r.simple_key && r.is_active !== false);
  const coded = { ...f, title: fromFriendly(f.title), body: fromFriendly(f.body) };

  const brainSteps = brain.enabled ? previewSteps(brain, prayer, plan) : [];
  const setBrainCount = async (n) => {
    try {
      await saveBrain({ ...brain, steps: { ...brain.steps, [prayer]: n } });
      await callAdmin(supabase, { action: "replan" }).catch(() => null);
      toast.success(`${name}-এ এখন ${bnNum(n)}টি বার্তা যাবে`);
    } catch (e) { toast.error(e.message); }
  };
  const save = async () => {
    setBusy("save");
    const { upserts, deactivate } = planSimpleSave(prayer, coded, rules);
    for (const u of upserts) {
      const q = u.id
        ? supabase.from("notification_rules").update(u.row).eq("id", u.id)
        : supabase.from("notification_rules").insert({ ...u.row, simple_key: u.simple_key, created_by: user?.id });
      const { error } = await q;
      if (error) { setBusy(""); return toast.error(error.message); }
    }
    if (deactivate.length) {
      const { error } = await supabase.from("notification_rules").update({ is_active: false }).in("id", deactivate);
      if (error) { setBusy(""); return toast.error(error.message); }
    }
    // Both tabs of this prayer stay on; the rules themselves decide what goes.
    await supabase.from("notification_sections").upsert(["push", "email"].map((channel) => ({ section: prayer, channel, is_enabled: true })), { onConflict: "section,channel" });
    setBusy("");
    toast.success(`${name}-এর সেটিং সংরক্ষণ হয়েছে। ইঞ্জিন ১০ মিনিটের মধ্যে নতুন সময়ে মেসেজ সাজাবে।`);
    load();
  };
  const test = async (kind) => {
    const { upserts } = planSimpleSave(prayer, { ...coded, push_on: true, email_before: f.email_before || 10, email_missed: f.email_missed || 30 }, rules);
    const u = upserts.find((x) => x.simple_key.endsWith(kind));
    if (!u) return;
    setBusy(`test-${kind}`);
    try {
      await callAdmin(supabase, { action: "test_rule", rule: { ...u.row, rule_type: u.row.rule_type === "until_jamaat" ? "waqt" : u.row.rule_type, id: u.id || undefined } });
      toast.success(kind === "push" ? "আপনার ফোন ও ইনবক্সে টেস্ট পাঠানো হয়েছে" : "আপনার জিমেইলে টেস্ট পাঠানো হয়েছে");
    } catch (e) { toast.error(e.message); }
    setBusy("");
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-2xl font-bold">{name}</h2>
          <p className="text-sm text-gray-600 dark:text-slate-300">
            আজ: ওয়াক্ত শুরু <strong>{clock(waqt)}</strong> · জামাত <strong>{jamaat ? clock(jamaat) : "—"}</strong>
            {plan.mosque && <> ({plan.mosque.name}{plan.fromCalendar ? ", ক্যালেন্ডার থেকে" : ""})</>}
          </p>
        </div>
        <Link to="/namaz/admin/calendar" className="text-sm text-primary underline">সময় বদলাতে: ক্যালেন্ডার</Link>
      </div>

      {brain.enabled ? (
        <Card>
          <SectionTitle right={<Link to="/namaz/admin/brain" className="text-sm text-primary underline">মূল মস্তিষ্কের সব সেটিং</Link>}>
            <span className="inline-flex items-center gap-2"><FiCpu aria-hidden /> ফোন ও ইনবক্সের বার্তা (মূল মস্তিষ্ক)</span>
          </SectionTitle>
          <Field label="ওয়াক্ত শুরু থেকে জামাত পর্যন্ত মোট বার্তা">
            <select className={`${inputCls} max-w-xs`} value={brain.steps[prayer]} onChange={(e) => setBrainCount(Number(e.target.value))}>
              {Array.from({ length: MAX_STEPS }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{bnNum(n)}টি বার্তা</option>)}
            </select>
          </Field>
          <div className="mt-3 flex flex-wrap gap-1 text-xs">
            {brainSteps.map((st) => (
              <span key={st.step} className={`rounded px-1.5 py-0.5 ${st.adhan ? "bg-primary text-white" : "bg-gray-100 dark:bg-slate-700"}`}>{clock(st.at)} {STAGE_BN[st.stage]}</span>
            ))}
          </div>
          <p className="mt-3 text-xs text-gray-500">প্রতিটি ধাপে আলাদা লেখা যায়, আজানের ধাপে আজান বাজে। প্রত্যেক ব্যবহারকারীর নিজের মসজিদ ও নিজের জামাতের সময় ধরে আলাদা হিসাব হয়। কেউ &quot;নামাজ পড়েছি&quot; চাপলে বাকিগুলো আর যায় না।</p>
        </Card>
      ) : (
      <Card>
        <SectionTitle><span className="inline-flex items-center gap-2"><FiBell aria-hidden /> ফোনের নোটিফিকেশন</span></SectionTitle>
        <Toggle label="চালু" description="ওয়াক্ত শুরু থেকে জামাত পর্যন্ত। প্রতিটি মেসেজ ব্যবহারকারীর নিজের আইডির ইনবক্সে জমা থাকবে; ফোনে নোটিফিকেশন চালু থাকলে ফোনও বাজবে।" checked={f.push_on} onChange={(v) => set({ push_on: v })} />
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="ওয়াক্ত শুরু থেকে জামাত পর্যন্ত কতবার">
            <select className={inputCls} disabled={!f.push_on} value={f.count} onChange={(e) => set({ count: Number(e.target.value) })}>
              {SIMPLE_COUNTS.map((n) => <option key={n} value={n}>{bnNum(n)} বার</option>)}
            </select>
          </Field>
          <Field label="আজান বাজবে">
            <select className={inputCls} disabled={!f.push_on} value={f.adhan} onChange={(e) => set({ adhan: e.target.value })}>
              {ADHAN_OPTIONS.map((a) => <option key={a} value={a}>{ADHAN_LABEL[a]}</option>)}
            </select>
          </Field>
        </div>
        {f.push_on && (
          <p className="mt-3 rounded-lg bg-blue-50 p-2 text-xs text-blue-800 dark:bg-blue-500/10 dark:text-blue-200">
            আজ যাবে: <strong>{sendTimes.join(", ") || "—"}</strong>।{" "}
            {gap ? "ওয়াক্ত থেকে জামাত পর্যন্ত সমান ভাগে; প্রত্যেক ব্যবহারকারীর নিজের মসজিদের জামাত ধরে হিসাব হবে।" : "জামাতের সময় জানা নেই, তাই ৫ মিনিট পরপর।"}
            {" "}কেউ &quot;নামাজ পড়েছি&quot; চাপলে তাকে বাকিগুলো আর যাবে না।
          </p>
        )}
        <button type="button" className="mt-3 text-sm text-primary underline" onClick={() => setShowText((v) => !v)}>{showText ? "লেখা লুকান" : "নোটিফিকেশনের লেখা বদলান (ঐচ্ছিক)"}</button>
        {showText && (
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <Field label="শিরোনাম" hint="«ওয়াক্তের নাম», «সময়», «জামাতের সময়», «মসজিদ/এলাকা» বসানো যায়"><input className={inputCls} maxLength={120} value={f.title} onChange={(e) => set({ title: e.target.value })} /></Field>
            <Field label="মূল লেখা"><textarea rows={3} className={inputCls} value={f.body} onChange={(e) => set({ body: e.target.value })} /></Field>
          </div>
        )}
      </Card>
      )}

      <Card>
        <SectionTitle><span className="inline-flex items-center gap-2"><FiMail aria-hidden /> জিমেইল (শুধু গুরুত্বপূর্ণ সময়ে)</span></SectionTitle>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="জামাতের আগে মনে করানো">
            <select className={inputCls} value={f.email_before} onChange={(e) => set({ email_before: Number(e.target.value) })}>
              {EMAIL_BEFORE_OPTIONS.map((n) => <option key={n} value={n}>{n ? `জামাতের ${bnNum(n)} মিনিট আগে` : "বন্ধ"}</option>)}
            </select>
          </Field>
          <Field label="নামাজ না পড়লে" hint="শুধু যারা তখনো &quot;পড়েছি&quot; চিহ্ন দেননি">
            <select className={inputCls} value={f.email_missed} onChange={(e) => set({ email_missed: Number(e.target.value) })}>
              {EMAIL_MISSED_OPTIONS.map((n) => <option key={n} value={n}>{n ? `জামাতের ${bnNum(n)} মিনিট পরে` : "বন্ধ"}</option>)}
            </select>
          </Field>
        </div>
        <p className="mt-2 text-xs text-gray-500">জিমেইলও ইনবক্সে জমা থাকে। একই মেসেজ ফোনে ও জিমেইলে গেলে ইনবক্সে একবারই দেখাবে।</p>
      </Card>

      {others.length > 0 && (
        <Notice>{name}-এর আরও {bnNum(others.length)}টি পুরনো মেসেজ চালু আছে। সংরক্ষণ করলে সেগুলো বন্ধ হবে, যাতে কাউকে একই মেসেজ বারবার না যায়।</Notice>
      )}

      <div className="flex flex-wrap gap-2">
        <Button onClick={save} disabled={busy === "save"}>{busy === "save" ? <Spinner /> : "সংরক্ষণ করুন"}</Button>
        {!brain.enabled && <Button variant="outline" onClick={() => test("push")} disabled={!!busy}><FiSend aria-hidden /> আমাকে নোটিফিকেশন টেস্ট</Button>}
        <Button variant="outline" onClick={() => test("email_before")} disabled={!!busy}><FiMail aria-hidden /> আমাকে জিমেইল টেস্ট</Button>
      </div>
    </div>
  );
};

export default SimplePrayerAdmin;
