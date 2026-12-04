/* eslint-disable react/prop-types, react-refresh/only-export-components */
// Shared pieces of the super admin's notification pages: the admin Edge
// Function call, Gmail daily limit card, adhan audio picker and the
// sent/failed log. All times are shown in Asia/Dhaka. Bangla only.
import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { useNamaz } from "../context/NamazContext";
import { Button, Card, Field, SectionTitle, inputCls } from "../components/ui";
import { CHANNEL_SHORT, STATUS_BN } from "./labels";
import { FiPlay, FiRefreshCw } from "react-icons/fi";

export const TZ = "Asia/Dhaka";
export const bn = (n) => new Intl.NumberFormat("bn-BD").format(n);
export const dhakaTime = (d) => (d ? new Intl.DateTimeFormat("bn-BD", { timeZone: TZ, dateStyle: "medium", timeStyle: "short" }).format(new Date(d)) : "—");
export const clock = (d) => (d ? new Intl.DateTimeFormat("bn-BD", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).format(d) : "—");
/** "YYYY-MM-DDTHH:mm" (typed in Dhaka time) ⇄ ISO instant. */
export const fromDhakaInput = (v) => (v ? new Date(`${v}:00+06:00`).toISOString() : null);
export const toDhakaInput = (iso) => {
  if (!iso) return "";
  const d = new Date(new Date(iso).getTime() + 6 * 3600000);
  return d.toISOString().slice(0, 16);
};

export async function callAdmin(supabase, body) {
  const { data, error } = await supabase.functions.invoke("admin-notify", { body });
  if (error) {
    let msg = error.message;
    try { const j = await error.context?.json?.(); if (j?.error) msg = j.error; } catch { /* ignore */ }
    throw new Error(msg);
  }
  if (!data?.ok) throw new Error(data?.error || "সমস্যা হয়েছে");
  return data;
}

// ---------------------------------------------------------------- Gmail limit + stats
export function EmailStats({ settings, saveSetting, reloadKey }) {
  const { supabase } = useNamaz();
  const [stats, setStats] = useState(null);
  const limits = settings.email_limits || { daily_limit: 500 };
  const load = useCallback(() => { callAdmin(supabase, { action: "email_stats" }).then(setStats).catch(() => setStats(null)); }, [supabase]);
  useEffect(() => { load(); }, [load, reloadKey]);
  const pct = stats ? Math.min(100, Math.round((stats.sent / stats.limit) * 100)) : 0;
  return (
    <Card>
      <SectionTitle right={<Button variant="outline" onClick={load}><FiRefreshCw aria-hidden /> রিফ্রেশ</Button>}>জিমেইলের আজকের হিসাব ও দৈনিক সীমা</SectionTitle>
      {stats ? (
        <>
          <div className="grid gap-3 sm:grid-cols-5">
            <Stat label="আজ পাঠানো" value={bn(stats.sent)} tone="text-blue-600" />
            <Stat label="ব্যর্থ" value={bn(stats.failed)} tone="text-red-600" />
            <Stat label="বাদ পড়েছে" value={bn(stats.skipped)} />
            <Stat label="অপেক্ষমাণ" value={bn(stats.waiting)} />
            <Stat label="আজ আর পাঠানো যাবে" value={bn(stats.remaining)} tone="text-primary" />
          </div>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-slate-800"><div className={`h-full ${pct >= 90 ? "bg-red-500" : "bg-primary"}`} style={{ width: `${pct}%` }} /></div>
          <p className="mt-1 text-xs text-gray-500">দৈনিক সীমা {bn(stats.limit)} (বাংলাদেশ সময় রাত ১২টায় নতুন দিন শুরু)। সীমা পূর্ণ হলে ঘোষণার ইমেইল পরের দিন যাবে, আর সময়-নির্ভর রিমাইন্ডার ইমেইল বাদ পড়বে (ফোনের নোটিফিকেশন চলতে থাকবে)।</p>
        </>
      ) : <p className="text-sm text-gray-500">হিসাব আনা যাচ্ছে না। সার্ভারের “admin-notify” ফাংশন চালু (deploy) হয়েছে কিনা দেখুন।</p>}
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <Field label="জিমেইলের দৈনিক সীমা" hint="সাধারণ Gmail: ৫০০, Google Workspace: ২০০০">
          <input type="number" min="1" max="100000" className={inputCls} defaultValue={limits.daily_limit ?? 500}
            onBlur={(e) => { const v = Math.max(1, Math.round(Number(e.target.value) || 500)); if (v !== limits.daily_limit) saveSetting("email_limits", { ...limits, daily_limit: v }, false); }} />
        </Field>
      </div>
    </Card>
  );
}
const Stat = ({ label, value, tone = "" }) => (
  <div className="rounded-xl border border-gray-100 p-3 dark:border-slate-700"><p className="text-xs text-gray-500">{label}</p><p className={`text-xl font-bold ${tone}`}>{value}</p></div>
);

// ---------------------------------------------------------------- adhan audio picker
export function AdhanAudioPicker({ value, onChange, defaultUrl }) {
  const { supabase } = useNamaz();
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const bucket = supabase.storage.from("adhan-audio");
  const load = useCallback(async () => {
    const { data } = await bucket.list("", { limit: 100, sortBy: { column: "created_at", order: "desc" } });
    setFiles((data || []).filter((f) => f.name && !f.name.startsWith(".")).map((f) => ({ name: f.name, url: bucket.getPublicUrl(f.name).data.publicUrl })));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => { load(); }, [load]);
  const upload = async (file) => {
    if (!file) return;
    if (!file.type.startsWith("audio/")) return toast.error("শুধু অডিও ফাইল (MP3/M4A/OGG/WAV) দিন");
    if (file.size > 10 * 1024 * 1024) return toast.error("ফাইল ১০ MB-এর কম হতে হবে");
    setBusy(true);
    const safe = file.name.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-+/, "");
    const path = `${Date.now()}-${safe || "adhan.mp3"}`;
    const { error } = await bucket.upload(path, file, { contentType: file.type, upsert: false });
    setBusy(false);
    if (error) return toast.error(`আপলোড হয়নি: ${error.message}`);
    toast.success("আজানের অডিও আপলোড হয়েছে");
    onChange(bucket.getPublicUrl(path).data.publicUrl);
    load();
  };
  const play = (url) => new Audio(url || defaultUrl).play().catch(() => toast.error("বাজানো যায়নি"));
  return (
    <div className="space-y-2">
      <select className={inputCls} value={files.some((f) => f.url === value) || !value ? value : "__custom"} onChange={(e) => onChange(e.target.value === "__custom" ? value || "https://" : e.target.value)}>
        <option value="">ডিফল্ট আজান ({defaultUrl})</option>
        {files.map((f) => <option key={f.url} value={f.url}>{f.name}</option>)}
        <option value="__custom">অন্য লিংক…</option>
      </select>
      {value && !files.some((f) => f.url === value) && <input className={inputCls} placeholder="https://…/adhan.mp3" value={value} onChange={(e) => onChange(e.target.value)} />}
      <div className="flex flex-wrap items-center gap-2">
        <label className={`btn btn-outline btn-sm ${busy ? "btn-disabled" : ""}`}>{busy ? "আপলোড হচ্ছে…" : "অডিও আপলোড"}<input type="file" accept="audio/*" className="hidden" onChange={(e) => upload(e.target.files?.[0])} /></label>
        <Button variant="outline" className="!min-h-0 !py-1 text-sm" onClick={() => play(value)}><FiPlay aria-hidden /> শুনে দেখুন</Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- delivery log (sent / failed)
export function DeliveryLog() {
  const { supabase } = useNamaz();
  const [channel, setChannel] = useState("email");
  const [status, setStatus] = useState("all");
  const [rows, setRows] = useState([]);
  const load = useCallback(async () => {
    let q = supabase.from("notification_logs").select("*").order("created_at", { ascending: false }).limit(100);
    if (channel !== "all") q = q.eq("channel", channel);
    if (status !== "all") q = q.eq("status", status);
    const { data, error } = await q;
    if (error) toast.error(error.message); else setRows(data || []);
  }, [supabase, channel, status]);
  useEffect(() => { load(); }, [load]);
  return (
    <Card>
      <SectionTitle right={
        <div className="flex gap-2">
          <select className="select select-bordered select-sm dark:bg-slate-900" value={channel} onChange={(e) => setChannel(e.target.value)}>
            <option value="email">জিমেইল</option><option value="push">নোটিফিকেশন</option><option value="in_app">পোর্টালের ভেতরে</option><option value="all">সব মাধ্যম</option>
          </select>
          <select className="select select-bordered select-sm dark:bg-slate-900" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">সব</option><option value="sent">পাঠানো</option><option value="failed">ব্যর্থ</option><option value="skipped">বাদ</option>
          </select>
          <Button variant="outline" className="!min-h-0 !py-1" onClick={load} aria-label="রিফ্রেশ"><FiRefreshCw aria-hidden /></Button>
        </div>
      }>পাঠানো / ব্যর্থ লগ</SectionTitle>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-xs">
          <thead><tr className="text-gray-500"><th className="p-2 text-start">সময় (ঢাকা)</th><th className="p-2 text-start">মাধ্যম</th><th className="p-2 text-start">অবস্থা</th><th className="p-2 text-start">বিস্তারিত</th></tr></thead>
          <tbody>{rows.map((l) => (
            <tr key={l.id} className="border-t border-gray-100 dark:border-slate-700">
              <td className="p-2 whitespace-nowrap">{dhakaTime(l.created_at)}</td>
              <td className="p-2">{CHANNEL_SHORT[l.channel] || l.channel}</td>
              <td className={`p-2 ${l.status === "sent" ? "text-blue-600" : l.status === "failed" ? "text-red-600" : "text-gray-500"}`}>{STATUS_BN[l.status] || l.status}</td>
              <td className="max-w-[320px] truncate p-2" title={l.error || l.provider_message_id || ""}>{l.error || l.provider_message_id || ""}</td>
            </tr>))}
          </tbody>
        </table>
        {!rows.length && <p className="p-2 text-sm text-gray-500">কোনো লগ নেই।</p>}
      </div>
    </Card>
  );
}

