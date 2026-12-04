// "আমার মসজিদ": the user's own mosque name and their own jamaat times by date
// range, e.g. "৪ ডিসেম্বর থেকে মাসের শেষ পর্যন্ত এশার জামাত রাত ৮:৩০".
// The central brain reads these automatically: the reminder stream, the adhan
// and the attendance question all follow them. A newer range wins where two overlap.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import { FiCalendar, FiTrash2 } from "react-icons/fi";
import { useNamaz } from "../context/NamazContext";
import { Button, Card, Field, Notice, SectionTitle, Spinner, inputCls } from "../components/ui";
import { endOfMonth, personalTimesForDate, validatePersonalSchedule } from "../lib/brain";
import { addDays, zonedDateString } from "../lib/prayer";
import { useJamaat, announceJamaatChange } from "../hooks/useJamaat";
import { localNumber } from "../i18n";

const PRAYER_KEYS = ["fajr", "dhuhr", "asr", "maghrib", "isha", "jumuah"];
const NAME = {
  bn: { fajr: "ফজর", dhuhr: "যোহর", asr: "আসর", maghrib: "মাগরিব", isha: "এশা", jumuah: "জুমা" },
  en: { fajr: "Fajr", dhuhr: "Dhuhr", asr: "Asr", maghrib: "Maghrib", isha: "Isha", jumuah: "Jumu'ah" },
};

const MyMosque = () => {
  const { lang, user, supabase, timeZone } = useNamaz();
  const L = (bn, en) => (lang === "en" ? en : bn);
  const N = NAME[lang === "en" ? "en" : "bn"];
  const today = zonedDateString(new Date(), timeZone);
  const jamaat = useJamaat(today);
  const [rows, setRows] = useState(null);
  const [name, setName] = useState("");
  const [savedName, setSavedName] = useState("");
  const [until, setUntil] = useState("month");
  const [f, setF] = useState({ prayers: ["isha"], jamaat_time: "20:30", start_date: today, end_date: "", note: "" });
  const [busy, setBusy] = useState(false);

  const fmtDate = (d) => (d ? new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "bn-BD", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`)) : "");
  const fmtTime = (hm) => {
    const [h, m] = String(hm).split(":").map(Number);
    return new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "bn-BD", { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(new Date(Date.UTC(2000, 0, 1, h, m)));
  };

  const load = useCallback(async () => {
    if (!supabase || !user) return;
    const [{ data: s }, { data: jp }] = await Promise.all([
      supabase.from("user_jamaat_schedules").select("*").eq("user_id", user.id).order("start_date", { ascending: false }),
      supabase.from("jamaat_preferences").select("own_mosque_name").eq("user_id", user.id).maybeSingle(),
    ]);
    setRows(s || []);
    setName(jp?.own_mosque_name || ""); setSavedName(jp?.own_mosque_name || "");
  }, [supabase, user]);
  useEffect(() => { load(); }, [load]);

  const endDate = until === "month" ? endOfMonth(f.start_date || today) : until === "date" ? f.end_date : "";
  const next7 = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(today, i)), [today]);

  if (!user) return <Notice tone="blue" action={<Link className="rounded-lg bg-primary px-3 py-1.5 text-sm text-white" to="/namaz/login">{L("লগইন", "Sign in")}</Link>}>{L("নিজের মসজিদ ও জামাতের সময় ঠিক করতে লগইন করুন।", "Sign in to set your mosque and jamaat times.")}</Notice>;

  const saveName = async () => {
    const v = name.trim().slice(0, 120);
    const { error } = await supabase.from("jamaat_preferences").upsert({ user_id: user.id, own_mosque_name: v || null }, { onConflict: "user_id" });
    if (error) return toast.error(error.message);
    setSavedName(v); toast.success(L("মসজিদের নাম সংরক্ষণ হয়েছে", "Mosque name saved"));
    announceJamaatChange();
  };

  const add = async (e) => {
    e.preventDefault();
    if (!f.prayers.length) return toast.error(L("অন্তত একটি ওয়াক্ত বাছাই করুন", "Pick at least one prayer"));
    const items = f.prayers.map((prayer) => ({ user_id: user.id, prayer, jamaat_time: f.jamaat_time, start_date: f.start_date, end_date: endDate || null, note: f.note.trim() || null }));
    const bad = items.map(validatePersonalSchedule).find(Boolean);
    if (bad) return toast.error(bad);
    setBusy(true);
    const { error } = await supabase.from("user_jamaat_schedules").insert(items);
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(L("জামাতের সময় যুক্ত হয়েছে। রিমাইন্ডার ১০ মিনিটের মধ্যে নতুন সময়ে চলবে।", "Added. Reminders follow the new time within 10 minutes."));
    setF((x) => ({ ...x, note: "" }));
    announceJamaatChange(); load();
  };
  const remove = async (r) => {
    if (!window.confirm(L("এই সময়সূচি মুছে ফেলবেন?", "Delete this schedule?"))) return;
    const { error } = await supabase.from("user_jamaat_schedules").delete().eq("id", r.id);
    if (error) return toast.error(error.message);
    announceJamaatChange(); load();
  };
  const toggle = async (r) => {
    const { error } = await supabase.from("user_jamaat_schedules").update({ is_active: !r.is_active, updated_at: new Date().toISOString() }).eq("id", r.id);
    if (error) return toast.error(error.message);
    announceJamaatChange(); load();
  };
  const togglePrayer = (p) => setF((x) => ({ ...x, prayers: x.prayers.includes(p) ? x.prayers.filter((y) => y !== p) : [...x.prayers, p] }));

  const current = (rows || []).filter((r) => !r.end_date || r.end_date >= today);
  const past = (rows || []).filter((r) => r.end_date && r.end_date < today);

  return (
    <>
      <Card>
        <SectionTitle>{L("আমার মসজিদ", "My mosque")}</SectionTitle>
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[220px] flex-1"><Field label={L("মসজিদের নাম", "Mosque name")}><input className={inputCls} maxLength={120} value={name} placeholder={L("যেমন: বায়তুল আমান জামে মসজিদ", "e.g. Baitul Aman Jame Masjid")} onChange={(e) => setName(e.target.value)} /></Field></div>
          <Button onClick={saveName} disabled={name.trim() === savedName}>{L("সংরক্ষণ", "Save")}</Button>
        </div>
        <p className="mt-2 text-sm text-gray-600 dark:text-slate-300">
          {jamaat.mosque ? L(`আজ যে সময় ধরা হচ্ছে: ${jamaat.mosque.name || "আপনার মসজিদ"}`, `Today's times come from: ${jamaat.mosque.name || "your mosque"}`) : L("এখনো কোনো মসজিদ নেই। নিচে নিজের জামাতের সময় দিন, বা রিমাইন্ডার পেজ থেকে তালিকার মসজিদ বেছে নিন।", "No mosque yet. Add your own jamaat times below, or pick a listed mosque on the Reminders page.")}
        </p>
      </Card>

      <Card>
        <SectionTitle>{L("জামাতের সময় যোগ করুন", "Add jamaat times")}</SectionTitle>
        <form onSubmit={add} className="space-y-3">
          <div>
            <p className="mb-1 text-sm font-medium">{L("কোন ওয়াক্ত", "Which prayers")}</p>
            <div className="flex flex-wrap gap-2">
              {PRAYER_KEYS.map((p) => (
                <button key={p} type="button" onClick={() => togglePrayer(p)} aria-pressed={f.prayers.includes(p)}
                  className={`rounded-full border px-3 py-1 text-sm ${f.prayers.includes(p) ? "border-primary bg-primary text-white" : "border-gray-300 dark:border-slate-600"}`}>{N[p]}</button>
              ))}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={L("জামাতের সময়", "Jamaat time")}><input type="time" required className={inputCls} value={f.jamaat_time} onChange={(e) => setF({ ...f, jamaat_time: e.target.value })} /></Field>
            <Field label={L("যেদিন থেকে", "From")}><input type="date" required className={inputCls} value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value })} /></Field>
            <Field label={L("যেদিন পর্যন্ত", "Until")}>
              <select className={inputCls} value={until} onChange={(e) => setUntil(e.target.value)}>
                <option value="month">{L("মাসের শেষ পর্যন্ত", "End of the month")}</option>
                <option value="date">{L("নির্দিষ্ট তারিখ", "A date")}</option>
                <option value="open">{L("পরিবর্তন না করা পর্যন্ত", "Until I change it")}</option>
              </select>
            </Field>
          </div>
          {until === "date" && <Field label={L("শেষ তারিখ", "End date")}><input type="date" required min={f.start_date} className={`${inputCls} max-w-xs`} value={f.end_date} onChange={(e) => setF({ ...f, end_date: e.target.value })} /></Field>}
          <Field label={L("নোট (ঐচ্ছিক)", "Note (optional)")}><input className={inputCls} maxLength={200} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
          <p className="rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-900 dark:bg-slate-800 dark:text-blue-100">
            {f.prayers.map((p) => N[p]).join(", ") || "—"}: {fmtTime(f.jamaat_time)}, {fmtDate(f.start_date)} {L("থেকে", "to")} {endDate ? fmtDate(endDate) : L("পরিবর্তন না করা পর্যন্ত", "until changed")}
          </p>
          <Button type="submit" disabled={busy}>{busy ? <Spinner /> : L("যোগ করুন", "Add")}</Button>
        </form>
      </Card>

      <Card>
        <SectionTitle right={<FiCalendar aria-hidden className="text-primary" />}>{L("আগামী ৭ দিন", "Next 7 days")}</SectionTitle>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead><tr className="text-gray-500"><th className="p-1.5 text-start">{L("তারিখ", "Date")}</th>{PRAYER_KEYS.map((p) => <th key={p} className="p-1.5 text-start">{N[p]}</th>)}</tr></thead>
            <tbody>
              {next7.map((d) => {
                const own = personalTimesForDate(rows || [], d);
                return (
                  <tr key={d} className="border-t border-gray-100 dark:border-slate-700">
                    <td className="p-1.5 whitespace-nowrap">{fmtDate(d)}</td>
                    {PRAYER_KEYS.map((p) => <td key={p} className="p-1.5">{own[p] ? <span className="font-semibold text-primary">{fmtTime(own[p])}</span> : <span className="text-gray-400">{L("মসজিদ অনুযায়ী", "mosque")}</span>}</td>)}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <SectionTitle>{L("আমার সময়সূচি", "My schedules")}</SectionTitle>
        {!rows ? <Spinner /> : !rows.length ? <p className="text-sm text-gray-500">{L("এখনো কিছু যোগ করা হয়নি।", "Nothing added yet.")}</p> : (
          <ul className="divide-y divide-gray-100 dark:divide-slate-700">
            {[...current, ...past].map((r) => (
              <li key={r.id} className={`flex flex-wrap items-center gap-3 py-2 ${!r.is_active || (r.end_date && r.end_date < today) ? "opacity-50" : ""}`}>
                <span className="w-16 font-semibold">{N[r.prayer]}</span>
                <span className="w-20 tabular-nums">{fmtTime(r.jamaat_time)}</span>
                <span className="min-w-0 flex-1 text-sm text-gray-600 dark:text-slate-300">{fmtDate(r.start_date)} – {r.end_date ? fmtDate(r.end_date) : L("চলমান", "ongoing")}{r.note ? ` · ${r.note}` : ""}</span>
                <Button variant="ghost" className="!min-h-0 !px-2 !py-1 text-xs" onClick={() => toggle(r)}>{r.is_active ? L("বন্ধ", "Pause") : L("চালু", "Resume")}</Button>
                <Button variant="ghost" className="!min-h-0 !px-2 !py-1 text-red-600" aria-label={L("মুছুন", "Delete")} onClick={() => remove(r)}><FiTrash2 aria-hidden /></Button>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-gray-500">{L(`দুটি সময়সূচি একই দিনে পড়লে পরে শুরু হওয়াটি কার্যকর হয়। মোট ${localNumber((rows || []).length, lang)}টি।`, `If two overlap, the one starting later applies. ${(rows || []).length} in total.`)} <Link to="/namaz/jamaat" className="text-primary underline">{L("মসজিদের জামাত ক্যালেন্ডার", "Mosque jamaat calendar")}</Link></p>
      </Card>
    </>
  );
};

export default MyMosque;
