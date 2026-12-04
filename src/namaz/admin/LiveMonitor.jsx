/* eslint-disable react/prop-types */
// Super admin → "লাইভ মনিটর": a TV-style screen of what the engine is doing
// right now: messages leaving, how close to the planned second they leave,
// what is coming in the next hour, the timers, and any trouble. Refreshes on
// its own (every few seconds, and instantly when a message is logged).
// "পূর্ণ পর্দা" fills the screen, for a monitor on the wall.
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FiActivity, FiAlertTriangle, FiMaximize, FiMinimize, FiRefreshCw, FiUser } from "react-icons/fi";
import { useNamaz } from "../context/NamazContext";
import { Button, Spinner } from "../components/ui";
import { SECTION_BN, bnNum } from "./labels";
import { STAGE_BN } from "./brainHelpers";

const TZ = "Asia/Dhaka";
const t = (d, sec = true) => (d ? new Intl.DateTimeFormat("bn-BD", { timeZone: TZ, hour: "numeric", minute: "2-digit", ...(sec ? { second: "2-digit" } : {}) }).format(new Date(d)) : "—");
const ago = (d) => {
  if (!d) return "কখনো না";
  const s = Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / 1000));
  return s < 60 ? `${bnNum(s)} সেকেন্ড আগে` : s < 3600 ? `${bnNum(Math.round(s / 60))} মিনিট আগে` : `${bnNum(Math.round(s / 3600))} ঘণ্টা আগে`;
};
const KIND = {
  brain_step: "ধাপের বার্তা", brain_ask: "হাজিরার প্রশ্ন", brain_last_call: "শেষ সতর্কতা", brain_missed: "ছুটে যাওয়া", brain_report: "প্রতিবেদন",
  attendance: "হাজিরা", attendance_reply: "হাজিরার উত্তর", rule_reminder: "নিয়মের বার্তা", announcement: "ঘোষণা", iftar: "ইফতার", sehri: "সেহরি",
};
const CH = { push: "ফোন", email: "জিমেইল", in_app: "ইনবক্স" };
const MODE = { sleep: "ঘুম", travel: "সফর", sick: "অসুস্থ" };

function Tile({ label, value, sub, tone = "" }) {
  return (
    <div className={`rounded-xl border p-3 ${tone || "border-slate-700 bg-slate-800/80"}`}>
      <p className="text-xs uppercase tracking-wide text-slate-400">{label}</p>
      <p className="mt-1 text-3xl font-bold tabular-nums text-white">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-slate-400">{sub}</p>}
    </div>
  );
}

const LiveMonitor = () => {
  const { supabase } = useNamaz();
  const [m, setM] = useState(null);
  const [err, setErr] = useState("");
  const [full, setFull] = useState(false);
  const [paused, setPaused] = useState(false);
  const box = useRef(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_live_monitor");
    if (error) setErr(error.message); else { setErr(""); setM(data); }
  }, [supabase]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (paused) return undefined;
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, [load, paused]);
  // A new delivery log row refreshes the screen at once (admins can read the logs).
  useEffect(() => {
    if (!supabase || paused) return undefined;
    let timer = null;
    const ch = supabase.channel("namaz-live-monitor")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notification_logs" }, () => { clearTimeout(timer); timer = setTimeout(load, 400); })
      .subscribe();
    return () => { clearTimeout(timer); supabase.removeChannel(ch); };
  }, [supabase, load, paused]);
  useEffect(() => {
    const h = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", h);
    return () => document.removeEventListener("fullscreenchange", h);
  }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else box.current?.requestFullscreen?.().catch(() => setFull((v) => !v));
  };

  const sent10 = m ? Object.values(m.sent_10m || {}).reduce((a, b) => a + Number(b), 0) : 0;
  const maxUp = Math.max(1, ...((m?.upcoming || []).map((u) => Number(u.n))));
  const timersOk = (m?.cron || []).length ? m.cron.every((c) => c.active) : null;
  const dispatcherAge = m?.last_dispatcher?.at ? (Date.now() - new Date(m.last_dispatcher.at).getTime()) / 1000 : null;

  return (
    <div ref={box} className={`rounded-2xl bg-slate-950 p-4 text-slate-100 ${full ? "fixed inset-0 z-[60] overflow-y-auto rounded-none p-6" : ""}`}>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <span className="relative flex h-3 w-3"><span className={`absolute inline-flex h-full w-full rounded-full ${paused ? "" : "animate-ping"} bg-sky-400 opacity-75`} /><span className="relative inline-flex h-3 w-3 rounded-full bg-sky-500" /></span>
        <h2 className="inline-flex items-center gap-2 text-xl font-bold"><FiActivity aria-hidden />লাইভ মনিটর</h2>
        <span className="text-sm tabular-nums text-slate-400">{m ? t(m.now) : ""}</span>
        <span className="ms-auto flex gap-2">
          <Button variant="outline" className="!min-h-0 !border-slate-600 !bg-slate-800 !py-1 !text-slate-100" onClick={() => setPaused((v) => !v)}>{paused ? "চালু করুন" : "থামান"}</Button>
          <Button variant="outline" className="!min-h-0 !border-slate-600 !bg-slate-800 !py-1 !text-slate-100" onClick={load} aria-label="রিফ্রেশ"><FiRefreshCw aria-hidden /></Button>
          <Button variant="outline" className="!min-h-0 !border-slate-600 !bg-slate-800 !py-1 !text-slate-100" onClick={toggleFull}>{full ? <FiMinimize aria-hidden /> : <FiMaximize aria-hidden />}{full ? "ছোট করুন" : "পূর্ণ পর্দা"}</Button>
        </span>
      </div>
      {err && <p className="mb-3 rounded-lg bg-red-900/60 p-2 text-sm">{err}</p>}
      {!m ? <div className="py-16 text-center"><Spinner /></div> : (
        <>
          {(Number(m.overdue) > 0 || timersOk === false || (dispatcherAge !== null && dispatcherAge > 300 && Number(m.pending) > 0)) && (
            <div className="mb-3 flex items-center gap-2 rounded-lg border border-amber-500/50 bg-amber-900/40 p-2 text-sm text-amber-100">
              <FiAlertTriangle aria-hidden />
              {Number(m.overdue) > 0 && `${bnNum(m.overdue)}টি বার্তা সময় পেরিয়ে অপেক্ষায়। `}
              {timersOk === false && "একটি টাইমার বন্ধ আছে। "}
              {dispatcherAge > 300 && "পাঠানোর টাইমার ৫ মিনিট ধরে কিছু লেখেনি।"}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
            <Tile label="ব্যবহারকারী" value={bnNum(m.users)} sub={`এখন অনলাইন ${bnNum(m.online)}`} />
            <Tile label="নোটিফিকেশন চালু ফোন" value={bnNum(m.devices)} />
            <Tile label="গত ১০ মিনিটে গেছে" value={bnNum(sent10)} sub={Object.entries(m.sent_10m || {}).map(([k, v]) => `${CH[k] || k} ${bnNum(v)}`).join(" · ") || "—"} />
            <Tile label="আজ মোট গেছে" value={bnNum(m.sent_today)} />
            <Tile label="অপেক্ষায়" value={bnNum(m.pending)} sub={`পাঠানো চলছে ${bnNum(m.processing)}`} />
            <Tile label="সময় পেরিয়ে" value={bnNum(m.overdue)} tone={Number(m.overdue) > 0 ? "border-amber-500/60 bg-amber-900/30" : ""} />
            <Tile label="ব্যর্থ (১০ মিনিট)" value={bnNum(m.failed_10m)} tone={Number(m.failed_10m) > 0 ? "border-red-500/60 bg-red-900/30" : ""} />
            <Tile label="সময় থেকে দেরি" value={m.lag?.n ? `${bnNum(m.lag.avg)} সে.` : "—"} sub={m.lag?.n ? `৯৫% বার্তা ${bnNum(m.lag.p95)} সেকেন্ডের মধ্যে` : "গত ১৫ মিনিটে কিছু যায়নি"} />
          </div>

          <div className="mt-4 grid gap-4 xl:grid-cols-3">
            <section className="rounded-xl border border-slate-700 bg-slate-900 p-3 xl:col-span-2">
              <h3 className="mb-2 text-sm font-semibold text-slate-300">এই মুহূর্তে যা যাচ্ছে</h3>
              <ul className="max-h-[420px] divide-y divide-slate-800 overflow-y-auto text-sm">
                {(m.stream || []).map((r, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1.5">
                    <span className="w-24 shrink-0 tabular-nums text-slate-400">{t(r.at)}</span>
                    <span className={`w-14 shrink-0 rounded px-1.5 text-center text-xs ${r.status === "sent" ? "bg-sky-800 text-sky-100" : r.status === "failed" ? "bg-red-800 text-red-100" : "bg-slate-700 text-slate-200"}`}>{r.status === "sent" ? "গেছে" : r.status === "failed" ? "ব্যর্থ" : "বাদ"}</span>
                    <span className="w-14 shrink-0 text-xs text-slate-400">{CH[r.channel] || r.channel}</span>
                    <span className="min-w-0 flex-1 truncate">
                      {KIND[r.kind] || r.kind || "—"}{r.prayer ? ` · ${SECTION_BN[r.prayer] || r.prayer}` : ""}{r.stage ? ` · ${STAGE_BN[r.stage] || r.stage}` : ""}
                      {r.error && <span className="ms-2 text-xs text-red-300">{r.error}</span>}
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs text-slate-400"><FiUser aria-hidden />{r.member_id || ""} {r.name || ""}</span>
                  </li>
                ))}
                {!(m.stream || []).length && <li className="py-6 text-center text-slate-500">এখনো কিছু যায়নি</li>}
              </ul>
            </section>

            <div className="space-y-4">
              <section className="rounded-xl border border-slate-700 bg-slate-900 p-3">
                <h3 className="mb-2 text-sm font-semibold text-slate-300">আগামী ৬০ মিনিট</h3>
                <div className="flex h-28 items-end gap-0.5">
                  {(m.upcoming || []).map((u) => (
                    <div key={u.at} title={`${t(u.at, false)}: ${bnNum(u.n)}টি`} className="flex-1 rounded-t bg-sky-500/80" style={{ height: `${Math.max(4, (Number(u.n) / maxUp) * 100)}%` }} />
                  ))}
                  {!(m.upcoming || []).length && <p className="w-full self-center text-center text-xs text-slate-500">এই এক ঘণ্টায় কিছু নেই</p>}
                </div>
              </section>
              <section className="rounded-xl border border-slate-700 bg-slate-900 p-3 text-sm">
                <h3 className="mb-2 text-sm font-semibold text-slate-300">ইঞ্জিন</h3>
                <p>সময়সূচি সাজানো: <span className="text-slate-300">{ago(m.last_scheduler?.at)}</span></p>
                <p className="truncate text-xs text-slate-500">{m.last_scheduler?.message}</p>
                <p className="mt-1">পাঠানো: <span className="text-slate-300">{ago(m.last_dispatcher?.at)}</span></p>
                <p className="truncate text-xs text-slate-500">{m.last_dispatcher?.message}</p>
                <ul className="mt-2 space-y-0.5 text-xs">
                  {(m.cron || []).map((c) => <li key={c.name} className="flex justify-between gap-2"><span className={c.active ? "text-slate-300" : "text-red-300"}>{c.name}</span><span className="text-slate-500">{c.schedule} · {ago(c.last)}</span></li>)}
                </ul>
              </section>
              <section className="rounded-xl border border-slate-700 bg-slate-900 p-3 text-sm">
                <h3 className="mb-2 text-sm font-semibold text-slate-300">আজ কোন ধরনের বার্তা</h3>
                <ul className="space-y-0.5 text-xs">
                  {Object.entries(m.by_kind || {}).sort((a, b) => b[1] - a[1]).map(([k, n]) => <li key={k} className="flex justify-between"><span>{KIND[k] || k}</span><span className="tabular-nums">{bnNum(n)}</span></li>)}
                </ul>
                {Object.keys(m.modes || {}).length > 0 && (
                  <p className="mt-2 text-xs text-slate-400">বিশেষ অবস্থায়: {Object.entries(m.modes).map(([k, n]) => `${MODE[k] || k} ${bnNum(n)}`).join(" · ")}</p>
                )}
              </section>
            </div>
          </div>
          {!full && <p className="mt-3 text-xs text-slate-500">কোনো ব্যবহারকারীর সব বার্তা দেখতে বা থামাতে: <Link className="text-sky-300 underline" to="/namaz/admin/users">ব্যবহারকারী</Link> পেজে নাম চাপুন।</p>}
        </>
      )}
    </div>
  );
};

export default LiveMonitor;
