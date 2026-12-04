// Quiet hours and the user's current situation (sleep, travel, sick). The
// central brain reads this before every message: "reduce" keeps only the
// essential ones (waqt start, adhan, jamaat), "mute" stops them for the time.
// Travel mode follows the waqt where the user is and reminds about qasr.
import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { useNamaz } from "../context/NamazContext";
import { Button, Card, Field, SectionTitle, Toggle, inputCls } from "./ui";
import { activeState } from "../lib/brain";

const MODES = [
  { key: "normal", bn: "স্বাভাবিক", en: "Normal" },
  { key: "sleep", bn: "ঘুম / বিশ্রাম", en: "Sleep / rest" },
  { key: "travel", bn: "সফরে আছি", en: "Travelling" },
  { key: "sick", bn: "অসুস্থ", en: "Unwell" },
];
const UNTIL = [
  { key: "2h", h: 2, bn: "২ ঘণ্টা", en: "2 hours" }, { key: "8h", h: 8, bn: "৮ ঘণ্টা", en: "8 hours" },
  { key: "1d", h: 24, bn: "১ দিন", en: "1 day" }, { key: "3d", h: 72, bn: "৩ দিন", en: "3 days" },
  { key: "7d", h: 168, bn: "৭ দিন", en: "7 days" }, { key: "off", h: 0, bn: "নিজে বন্ধ না করা পর্যন্ত", en: "Until I turn it off" },
];

export default function MyStateCard() {
  const { lang, user, supabase } = useNamaz();
  const L = (bn, en) => (lang === "en" ? en : bn);
  const [s, setS] = useState(null);
  const [until, setUntil] = useState("1d");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!supabase || !user) return;
    const { data } = await supabase.from("user_brain_state").select("*").eq("user_id", user.id).maybeSingle();
    setS(data || { quiet_enabled: false, quiet_start: "23:00", quiet_end: "04:30", quiet_level: "reduce", mode: "normal", mode_level: "reduce", mode_until: null });
  }, [supabase, user]);
  useEffect(() => { load(); }, [load]);
  if (!user || !s) return null;

  const save = async (patch, msg) => {
    setBusy(true);
    const row = { ...s, ...patch, user_id: user.id, updated_at: new Date().toISOString() };
    const { data, error } = await supabase.from("user_brain_state").upsert(row, { onConflict: "user_id" }).select().maybeSingle();
    setBusy(false);
    if (error) return toast.error(error.message);
    setS(data || row);
    if (msg) toast.success(msg);
  };
  const live = activeState(s);
  const setMode = (mode) => {
    const u = UNTIL.find((x) => x.key === until);
    const mode_until = mode === "normal" || !u?.h ? null : new Date(Date.now() + u.h * 3600000).toISOString();
    save({ mode, mode_until }, mode === "normal" ? L("স্বাভাবিক অবস্থায় ফিরেছেন", "Back to normal") : L("অবস্থা সংরক্ষণ হয়েছে", "Saved"));
  };
  const untilText = live.mode !== "normal" && s.mode_until
    ? new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "bn-BD", { weekday: "short", hour: "numeric", minute: "2-digit" }).format(new Date(s.mode_until))
    : "";

  return (
    <Card>
      <SectionTitle>{L("নীরব সময় ও বর্তমান অবস্থা", "Quiet hours and your situation")}</SectionTitle>
      <Toggle label={L("প্রতিদিনের নীরব সময়", "Daily quiet hours")} description={L("এই সময়ে শুধু জরুরি বার্তা (ওয়াক্ত শুরু, আজান, জামাত) যাবে, বা কিছুই যাবে না।", "Only essential messages (waqt start, adhan, jamaat), or none, during this time.")}
        checked={s.quiet_enabled} disabled={busy} onChange={(v) => save({ quiet_enabled: v })} />
      {s.quiet_enabled && (
        <div className="mt-2 grid gap-3 sm:grid-cols-3">
          <Field label={L("শুরু", "From")}><input type="time" className={inputCls} value={s.quiet_start} onChange={(e) => setS({ ...s, quiet_start: e.target.value })} onBlur={() => save({})} /></Field>
          <Field label={L("শেষ", "To")}><input type="time" className={inputCls} value={s.quiet_end} onChange={(e) => setS({ ...s, quiet_end: e.target.value })} onBlur={() => save({})} /></Field>
          <Field label={L("এই সময়ে", "During it")}>
            <select className={inputCls} value={s.quiet_level} onChange={(e) => save({ quiet_level: e.target.value })}>
              <option value="reduce">{L("শুধু জরুরি বার্তা", "Essential only")}</option>
              <option value="mute">{L("কিছুই না", "Nothing")}</option>
            </select>
          </Field>
        </div>
      )}

      <div className="mt-4 border-t border-gray-100 pt-3 dark:border-slate-700">
        <p className="text-sm font-medium">{L("এখন আমি", "Right now I am")}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {MODES.map((m) => (
            <button key={m.key} type="button" disabled={busy} onClick={() => setMode(m.key)} aria-pressed={live.mode === m.key}
              className={`rounded-full border px-3 py-1.5 text-sm ${live.mode === m.key ? "border-primary bg-primary text-white" : "border-gray-300 dark:border-slate-600"}`}>{L(m.bn, m.en)}</button>
          ))}
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label={L("কতক্ষণের জন্য", "For how long")}>
            <select className={inputCls} value={until} onChange={(e) => setUntil(e.target.value)}>{UNTIL.map((u) => <option key={u.key} value={u.key}>{L(u.bn, u.en)}</option>)}</select>
          </Field>
          <Field label={L("ঘুম বা অসুস্থ থাকলে", "When asleep or unwell")}>
            <select className={inputCls} value={s.mode_level} onChange={(e) => save({ mode_level: e.target.value })}>
              <option value="reduce">{L("শুধু জরুরি বার্তা", "Essential only")}</option>
              <option value="mute">{L("সব থামান", "Stop all")}</option>
            </select>
          </Field>
        </div>
        <p className="mt-2 text-xs text-gray-500 dark:text-slate-400">
          {live.mode === "travel" ? L("সফর: যেখানে আছেন সেখানকার ওয়াক্ত ধরে বার্তা যাবে, যোহর-আসর-এশায় কসরের কথা মনে করানো হবে। জেলা বদলালে রিমাইন্ডার পেজে নতুন জেলা দিন।", "Travel: messages follow the waqt where you are and remind you of qasr for Dhuhr, Asr and Isha. Change your district on the Reminders page.")
            : live.mode === "sick" ? L("অসুস্থতা: ছুটে যাওয়ার সতর্কবার্তা যাবে না, আল্লাহ আপনাকে সুস্থ করুন।", "Unwell: no missed-prayer alerts. May Allah grant you recovery.")
            : live.mode === "sleep" ? L("ঘুম: আপনার বাছাই অনুযায়ী বার্তা কমানো বা থামানো আছে।", "Sleep: messages are reduced or stopped as you chose.") : L("স্বাভাবিক: সব বার্তা নিয়মমতো যাবে।", "Normal: all messages as usual.")}
          {untilText && ` ${L("চলবে", "Until")} ${untilText}।`}
        </p>
        {live.mode !== "normal" && <Button variant="outline" className="mt-2" onClick={() => setMode("normal")} disabled={busy}>{L("স্বাভাবিক অবস্থায় ফিরুন", "Back to normal")}</Button>}
      </div>
    </Card>
  );
}
