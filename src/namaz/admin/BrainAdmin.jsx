// Super admin → "মূল মস্তিষ্ক": how the central engine talks to every user.
// One place for the step-by-step stream (how many messages per prayer, from the
// start of the waqt to the jamaat), the attendance question, missed-prayer care,
// reports, personalisation, and the message library (ayah, hadith, nasihat).
import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { FiBookOpen, FiCpu, FiEdit2, FiPlus, FiSend, FiTrash2 } from "react-icons/fi";
import { useNamaz } from "../context/NamazContext";
import { Button, Card, Field, Notice, SectionTitle, Spinner, Toggle, inputCls } from "../components/ui";
import { BRAIN_PRAYERS, MAX_STEPS, normalizeBrain } from "../lib/brain";
import { KIND_BN, STAGE_BN, previewSteps, useBrainSettings } from "./brainHelpers";
import { SECTION_BN, bnNum } from "./labels";
import { callAdmin, clock } from "./NotifyAdmin";
import { useTodayPlan } from "./SimplePrayerAdmin";

function Library() {
  const { supabase } = useNamaz();
  const [rows, setRows] = useState(null);
  const [edit, setEdit] = useState(null);
  const [filter, setFilter] = useState("all");
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("brain_messages").select("*").order("kind").order("stage");
    if (error) return toast.error(error.message);
    setRows(data || []);
  }, [supabase]);
  useEffect(() => { load(); }, [load]);
  const save = async () => {
    const row = { kind: edit.kind, stage: edit.stage, prayer: edit.prayer || null, body_bn: edit.body_bn.trim(), body_en: edit.body_en?.trim() || null, source: edit.source?.trim() || null, is_active: edit.is_active !== false };
    if (row.body_bn.length < 2) return toast.error("বাংলা লেখা দিন");
    const q = edit.id ? supabase.from("brain_messages").update(row).eq("id", edit.id) : supabase.from("brain_messages").insert(row);
    const { error } = await q;
    if (error) return toast.error(error.message);
    toast.success("সংরক্ষণ হয়েছে");
    setEdit(null); load();
  };
  const remove = async (r) => {
    if (!window.confirm("এই বার্তাটি মুছে ফেলবেন?")) return;
    const { error } = await supabase.from("brain_messages").delete().eq("id", r.id);
    if (error) return toast.error(error.message);
    load();
  };
  const toggle = async (r) => {
    const { error } = await supabase.from("brain_messages").update({ is_active: !r.is_active }).eq("id", r.id);
    if (error) return toast.error(error.message);
    load();
  };
  const shown = (rows || []).filter((r) => filter === "all" || r.kind === filter);
  return (
    <Card>
      <SectionTitle right={<Button variant="outline" onClick={() => setEdit({ kind: "nasihat", stage: "any", prayer: "", body_bn: "", body_en: "", source: "" })}><FiPlus aria-hidden />নতুন বার্তা</Button>}>
        <span className="inline-flex items-center gap-2"><FiBookOpen aria-hidden />বার্তার ভান্ডার</span>
      </SectionTitle>
      <p className="mb-3 text-sm text-gray-600 dark:text-slate-300">প্রতিটি ধাপে মস্তিষ্ক এখান থেকে একটি আয়াত, হাদিস বা নসিহত বেছে নেয়। একই দিনে একই ব্যবহারকারীকে একই লেখা দুবার যায় না, আর প্রতিদিন পালা করে বদলায়।</p>
      <div className="mb-3 flex flex-wrap gap-1">
        {["all", "ayah", "hadith", "nasihat"].map((k) => (
          <button key={k} type="button" onClick={() => setFilter(k)} className={`rounded-full px-3 py-1 text-sm ${filter === k ? "bg-primary text-white" : "bg-gray-100 dark:bg-slate-700"}`}>
            {k === "all" ? "সব" : KIND_BN[k]} {rows && <span className="opacity-75">({bnNum((rows || []).filter((r) => k === "all" || r.kind === k).length)})</span>}
          </button>
        ))}
      </div>
      {edit && (
        <div className="mb-4 space-y-3 rounded-xl border border-blue-200 bg-blue-50/50 p-3 dark:border-slate-600 dark:bg-slate-900">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="ধরন"><select className={inputCls} value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value })}>{Object.entries(KIND_BN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="কোন ধাপে"><select className={inputCls} value={edit.stage} onChange={(e) => setEdit({ ...edit, stage: e.target.value })}>{["any", "prepare", "adhan", "jamaat", "ask", "missed", "prayed", "streak", "travel"].map((k) => <option key={k} value={k}>{STAGE_BN[k]}</option>)}</select></Field>
            <Field label="ওয়াক্ত"><select className={inputCls} value={edit.prayer || ""} onChange={(e) => setEdit({ ...edit, prayer: e.target.value })}><option value="">সব ওয়াক্ত</option>{BRAIN_PRAYERS.map((p) => <option key={p} value={p}>{SECTION_BN[p]}</option>)}</select></Field>
          </div>
          <Field label="বাংলা লেখা"><textarea rows={2} maxLength={600} className={inputCls} value={edit.body_bn} onChange={(e) => setEdit({ ...edit, body_bn: e.target.value })} /></Field>
          <Field label="English (ঐচ্ছিক)"><textarea rows={2} maxLength={600} className={inputCls} value={edit.body_en || ""} onChange={(e) => setEdit({ ...edit, body_en: e.target.value })} /></Field>
          <Field label="সূত্র" hint="যেমন: সহিহ বুখারি ৫২৭, সূরা আন-নিসা ৪:১০৩"><input maxLength={120} className={inputCls} value={edit.source || ""} onChange={(e) => setEdit({ ...edit, source: e.target.value })} /></Field>
          <div className="flex gap-2"><Button onClick={save}>সংরক্ষণ</Button><Button variant="outline" onClick={() => setEdit(null)}>বাতিল</Button></div>
        </div>
      )}
      {!rows ? <Spinner /> : (
        <ul className="divide-y divide-gray-100 dark:divide-slate-700">
          {shown.map((r) => (
            <li key={r.id} className={`flex flex-wrap items-start gap-3 py-2 ${r.is_active ? "" : "opacity-50"}`}>
              <span className="mt-0.5 shrink-0 rounded-md bg-blue-100 px-2 py-0.5 text-xs text-blue-800 dark:bg-blue-500/20 dark:text-blue-200">{KIND_BN[r.kind]} · {STAGE_BN[r.stage]}{r.prayer ? ` · ${SECTION_BN[r.prayer]}` : ""}</span>
              <span className="min-w-0 flex-1 text-sm">{r.body_bn}{r.source && <span className="block text-xs text-gray-500">{r.source}</span>}</span>
              <span className="flex shrink-0 gap-1">
                <Button variant="ghost" className="!min-h-0 !px-2 !py-1" onClick={() => toggle(r)}>{r.is_active ? "বন্ধ" : "চালু"}</Button>
                <Button variant="ghost" className="!min-h-0 !px-2 !py-1" aria-label="এডিট" onClick={() => setEdit(r)}><FiEdit2 aria-hidden /></Button>
                <Button variant="ghost" className="!min-h-0 !px-2 !py-1 text-red-600" aria-label="মুছুন" onClick={() => remove(r)}><FiTrash2 aria-hidden /></Button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

const BrainAdmin = () => {
  const { supabase } = useNamaz();
  const { brain, save } = useBrainSettings();
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState("");
  const [testPrayer, setTestPrayer] = useState("dhuhr");
  const [testStage, setTestStage] = useState("start");
  const plan = useTodayPlan();
  useEffect(() => { if (brain) setF(brain); }, [brain]);
  const previews = useMemo(() => (f ? Object.fromEntries(BRAIN_PRAYERS.map((p) => [p, previewSteps(normalizeBrain(f), p, plan)])) : {}), [f, plan]);
  if (!f) return <div className="py-16 text-center"><Spinner /></div>;
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const setStep = (p, n) => setF((x) => ({ ...x, steps: { ...x.steps, [p]: n } }));

  const submit = async () => {
    setBusy("save");
    try {
      const v = await save(f);
      // Shard count changes the timers that deliver messages.
      if (brain.dispatch_shards !== v.dispatch_shards) await supabase.rpc("namaz_configure_dispatchers", { _shards: v.dispatch_shards });
      await callAdmin(supabase, { action: "replan" }).catch(() => null);
      toast.success("সংরক্ষণ হয়েছে। নতুন নিয়মে বার্তা সাজানো হচ্ছে।");
    } catch (e) { toast.error(e.message); }
    setBusy("");
  };
  const test = async () => {
    setBusy("test");
    try {
      await callAdmin(supabase, { action: "test_brain", prayer: testPrayer, stage: testStage });
      toast.success("আপনার ফোন ও ইনবক্সে নমুনা বার্তা পাঠানো হয়েছে");
    } catch (e) { toast.error(e.message); }
    setBusy("");
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="inline-flex items-center gap-2 text-2xl font-bold"><FiCpu aria-hidden className="text-primary" />মূল মস্তিষ্ক</h2>
        <p className="text-sm text-gray-600 dark:text-slate-300">অ্যাপ খোলা থাকুক বা না থাকুক, সার্ভারে সারাক্ষণ চলে। প্রত্যেক ব্যবহারকারীর ওয়াক্ত, নিজের মসজিদের জামাত, অবস্থা (ঘুম, সফর, অসুস্থতা) আর গত ৩০ দিনের হাজিরা দেখে আলাদা করে বার্তা সাজায়।</p>
      </div>

      <Card>
        <Toggle label="মূল মস্তিষ্ক চালু" description="চালু থাকলে ফোন ও ইনবক্সের নামাজের বার্তা মস্তিষ্ক পাঠায় (পুরনো রিমাইন্ডার বন্ধ থাকে, যাতে কেউ একই বার্তা দুবার না পায়)। জিমেইলের নিয়ম, হাজিরার সময়সূচি, সেহরি-ইফতার ও ঘোষণা আগের মতোই চলে।" checked={f.enabled} onChange={(v) => set({ enabled: v })} />
      </Card>

      <Card>
        <SectionTitle>ধাপে ধাপে বার্তা: ওয়াক্ত শুরু থেকে জামাত পর্যন্ত</SectionTitle>
        <p className="mb-3 text-sm text-gray-600 dark:text-slate-300">প্রতিটি ধাপে আলাদা লেখা যায়: প্রথমে &quot;ওয়াক্ত শুরু হয়েছে, প্রস্তুতি নিন&quot;, তারপর অজু ও প্রস্তুতি, আজানের সময় আজান, এরপর স্মরণ ও সময় নষ্ট না করার নসিহত, শেষে জামাত। মাগরিবে ওয়াক্তের আগে থেকেই শুরু হয়।</p>
        <div className="grid gap-3 sm:grid-cols-5">
          {BRAIN_PRAYERS.map((p) => (
            <Field key={p} label={SECTION_BN[p]}>
              <select className={inputCls} value={f.steps[p]} onChange={(e) => setStep(p, Number(e.target.value))}>
                {Array.from({ length: MAX_STEPS }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{bnNum(n)}টি বার্তা</option>)}
              </select>
            </Field>
          ))}
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <Field label="মাগরিবে কত মিনিট আগে শুরু"><select className={inputCls} value={f.maghrib_lead_minutes} onChange={(e) => set({ maghrib_lead_minutes: Number(e.target.value) })}>{[10, 15, 20, 30, 45, 60].map((n) => <option key={n} value={n}>{bnNum(n)} মিনিট</option>)}</select></Field>
          <Field label="দুই বার্তার মাঝে অন্তত"><select className={inputCls} value={f.min_gap_minutes} onChange={(e) => set({ min_gap_minutes: Number(e.target.value) })}>{[1, 2, 3, 5, 10].map((n) => <option key={n} value={n}>{bnNum(n)} মিনিট</option>)}</select></Field>
          <Field label="যে ওয়াক্তে পিছিয়ে পড়ে, সেখানে বাড়তি" hint="গত ৩০ দিনে যে ওয়াক্ত বেশি ছুটেছে"><select className={inputCls} value={f.weak_boost} onChange={(e) => set({ weak_boost: Number(e.target.value) })}>{[0, 2, 3, 4, 5, 8].map((n) => <option key={n} value={n}>{n ? `${bnNum(n)}টি বার্তা` : "বাড়তি নয়"}</option>)}</select></Field>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[560px] text-xs">
            <thead><tr className="text-gray-500"><th className="p-1.5 text-start">আজ (ডিফল্ট মসজিদ)</th><th className="p-1.5 text-start">কখন কোন ধাপ যাবে</th></tr></thead>
            <tbody>
              {BRAIN_PRAYERS.map((p) => (
                <tr key={p} className="border-t border-gray-100 align-top dark:border-slate-700">
                  <td className="p-1.5 font-semibold">{SECTION_BN[p]}<span className="block font-normal text-gray-500">জামাত {plan.jamaat?.[p] ? clock(plan.jamaat[p]) : "—"}</span></td>
                  <td className="p-1.5">
                    <div className="flex flex-wrap gap-1">
                      {(previews[p] || []).map((s) => (
                        <span key={s.step} className={`rounded px-1.5 py-0.5 ${s.adhan ? "bg-primary text-white" : s.stage === "jamaat" || s.stage === "urgent" ? "bg-blue-200 text-blue-900 dark:bg-blue-500/30 dark:text-blue-100" : "bg-gray-100 dark:bg-slate-700"}`}>
                          {clock(s.at)} {STAGE_BN[s.stage]}
                        </span>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <SectionTitle>হাজিরা ও ছুটে যাওয়া নামাজ</SectionTitle>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="জামাতের কত মিনিট পরে জিজ্ঞাসা: &quot;নামাজ আদায় করেছেন কি?&quot;"><select className={inputCls} value={f.ask_after_minutes} onChange={(e) => set({ ask_after_minutes: Number(e.target.value) })}>{[5, 10, 15, 20, 30, 45, 60].map((n) => <option key={n} value={n}>{bnNum(n)} মিনিট</option>)}</select></Field>
          <Field label="ওয়াক্ত শেষের কত মিনিট আগে শেষ সতর্কতা"><select className={inputCls} value={f.last_call_minutes} onChange={(e) => set({ last_call_minutes: Number(e.target.value) })}>{[0, 15, 20, 30, 45, 60].map((n) => <option key={n} value={n}>{n ? `${bnNum(n)} মিনিট` : "বন্ধ"}</option>)}</select></Field>
        </div>
        <Toggle label="ওয়াক্ত শেষে হাজিরা না থাকলে কোমল বার্তা" description="ভর্ৎসনা নয়: কাজা আদায়ের উৎসাহ, গুরুত্ব দিয়ে। কেউ অসুস্থতা মোডে থাকলে যায় না।" checked={f.missed_alert} onChange={(v) => set({ missed_alert: v })} />
        <Toggle label="এই বার্তা জিমেইলেও" description="যারা ইমেইল চালু রেখেছেন ও ইমেইল যাচাই করেছেন" checked={f.missed_email} disabled={!f.missed_alert} onChange={(v) => set({ missed_email: v })} />
      </Card>

      <Card>
        <SectionTitle>প্রতিবেদন ও গতি</SectionTitle>
        <Toggle label="সাপ্তাহিক প্রতিবেদন (শুক্রবার সকালে)" checked={f.weekly_report} onChange={(v) => set({ weekly_report: v })} />
        <Toggle label="মাসিক প্রতিবেদন (মাসের ১ তারিখে)" checked={f.monthly_report} onChange={(v) => set({ monthly_report: v })} />
        <Field label="একসাথে পাঠানোর লাইন" hint="প্রতি লাইন ১০ সেকেন্ড পরপর চলে, সময়ের কয়েক সেকেন্ড আগে বার্তা তুলে নিয়ে ঠিক সময়ে একসাথে পাঠায়। কয়েক হাজার ব্যবহারকারী পর্যন্ত ১টি লাইনই যথেষ্ট। লাইভ মনিটরে দেরি বাড়লে লাইন বাড়ান; প্রতিটি লাইন মাসে প্রায় ২.৬ লাখবার সার্ভার ফাংশন চালায় (Supabase-এর মাসিক সীমা দেখে নিন)।">
          <select className={`${inputCls} max-w-xs`} value={f.dispatch_shards} onChange={(e) => set({ dispatch_shards: Number(e.target.value) })}>{[1, 2, 4, 6, 8, 12, 16].map((n) => <option key={n} value={n}>{bnNum(n)}টি লাইন</option>)}</select>
        </Field>
      </Card>

      <div className="flex flex-wrap items-end gap-2">
        <Button onClick={submit} disabled={busy === "save"}>{busy === "save" ? <Spinner /> : "সংরক্ষণ করুন"}</Button>
        <span className="ms-auto flex flex-wrap items-end gap-2">
          <select aria-label="ওয়াক্ত" className={`${inputCls} w-auto`} value={testPrayer} onChange={(e) => setTestPrayer(e.target.value)}>{BRAIN_PRAYERS.map((p) => <option key={p} value={p}>{SECTION_BN[p]}</option>)}</select>
          <select aria-label="ধাপ" className={`${inputCls} w-auto`} value={testStage} onChange={(e) => setTestStage(e.target.value)}>{["start", "prepare", "adhan", "remind", "urgent", "jamaat", "ask", "missed"].map((s) => <option key={s} value={s}>{STAGE_BN[s]}</option>)}</select>
          <Button variant="outline" onClick={test} disabled={!!busy}><FiSend aria-hidden />আমাকে নমুনা পাঠান</Button>
        </span>
      </div>
      {!f.enabled && <Notice>মূল মস্তিষ্ক বন্ধ: ফোনের বার্তা প্রতিটি নামাজের পেজের পুরনো নিয়মে যাবে।</Notice>}

      <Library />
    </div>
  );
};

export default BrainAdmin;
