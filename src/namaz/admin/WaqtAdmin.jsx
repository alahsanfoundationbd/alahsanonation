/* eslint-disable react/prop-types */
// Super admin → ওয়াক্ত: one page per section (ফজর … এশা, জুমা, ইফতার), each
// with two tabs: "নোটিফিকেশন" (phone/browser) and "জিমেইল". Per tab: on/off,
// messages (add, edit, copy, delete, on/off), timing, text, nasihat, buttons,
// adhan audio, today's send times, preview, "send me a test", "send to
// everyone now", and the "পড়ে নিব" follow-up. Placeholders show as simple
// Bangla chips («ওয়াক্তের নাম»); the database keeps {{prayer}} codes.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import { useNamaz } from "../context/NamazContext";
import { Button, Card, Field, Notice, SectionTitle, Toggle, inputCls } from "../components/ui";
import { ADHAN_PLAY, DEFAULT_SNOOZE_MINUTES, SECTIONS, basePrayer, normalizeRule, renderRuleMessage, ruleOffsets, sectionButtonActions, validateRule } from "../lib/rules";
import { computeDay } from "../lib/prayer";
import { PLACEHOLDERS, fromFriendly, insertAt, toFriendly } from "../lib/placeholders";
import { ACTION_BN, PLAY_BN, SECTION_BN, TAB_BN, bnNum as bn } from "./labels";
import { FiBell, FiMail, FiPlayCircle, FiSend, FiX } from "react-icons/fi";
import { useBranding } from "../../context/BrandingContext";
import { emailBrand } from "../../../supabase/functions/_shared/emailBrand.js";
import { copyRuleRow } from "./adminHelpers";
import { AdhanAudioPicker, EmailStats, TZ, callAdmin, clock } from "./NotifyAdmin";

const TEXT_FIELDS = ["title", "body", "nasihat", "email_subject"];
const FOLLOW_FIELDS = ["followup_title", "followup_body", "followup_nasihat", "followup_email_subject"];
const friendlyRow = (r, keys) => ({ ...r, ...Object.fromEntries(keys.map((k) => [k, toFriendly(r[k] || "")])) });
const codedRow = (r, keys) => ({ ...r, ...Object.fromEntries(keys.map((k) => [k, fromFriendly(r[k] || "")])) });

const defaultButtons = (section) => (section === "iftar"
  ? [{ label: "ইফতার করেছি", action: "done" }]
  : [{ label: "পড়েছি", action: "prayed" }, { label: "পড়ে নিব", action: "later" }]);

const blankRule = (section, channel) => ({
  prayer: section, rule_type: section === "jumuah" ? "jamaat" : "waqt", channels: [channel], offset_minutes: section === "iftar" ? -10 : 0,
  repeat_count: 1, repeat_interval_minutes: 5,
  title: section === "iftar" ? "«ওয়াক্তের নাম»-এর সময় হয়ে আসছে" : "«ওয়াক্তের নাম»-এর সময়",
  body: section === "iftar" ? "ইফতার «সময়»-এ («কত মিনিট» মিনিট «আগে/পরে»)।" : "«ওয়াক্তের নাম»-এর সময় হয়েছে («সময়»)।",
  nasihat: "", email_subject: "", buttons: defaultButtons(section), adhan_audio_url: "", adhan_play: "none", is_active: true,
});

function timingText(r) {
  const off = Number(r.offset_minutes) || 0;
  const base = r.prayer === "iftar" ? "ইফতারের" : r.rule_type === "jamaat" ? "জামাতের" : "ওয়াক্তের";
  const start = off === 0 ? `ঠিক ${base} সময়ে` : `${base} ${bn(Math.abs(off))} মিনিট ${off < 0 ? "আগে" : "পরে"}`;
  const n = Number(r.repeat_count) || 1;
  return n > 1 ? `${start} শুরু, ${bn(Number(r.repeat_interval_minutes) || 5)} মিনিট পরপর দিনে ${bn(n)} বার` : `${start}, দিনে ১ বার`;
}

/** Today's base time of a section in Dhaka (default location), or null. */
function useTodayTimes(settings) {
  const loc = settings.default_location || { latitude: 23.8103, longitude: 90.4125, timezone: TZ };
  return useMemo(() => {
    try {
      const date = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
      return computeDay({ latitude: loc.latitude, longitude: loc.longitude, date, timeZone: TZ, settings: settings.default_calculation || {}, overrides: [] });
    } catch { return null; }
  }, [loc.latitude, loc.longitude, settings.default_calculation]);
}
const isRamadanToday = (ramadan) => {
  const d = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
  return Boolean(ramadan?.enabled && ramadan.start_date && ramadan.end_date && d >= ramadan.start_date && d <= ramadan.end_date);
};
const isFridayToday = () => new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" }).format(new Date()) === "Fri";

// ---------------------------------------------------------------- placeholder chips
function VarChips({ onPick }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      <span className="text-xs text-gray-500">বসাতে চাপুন:</span>
      {PLACEHOLDERS.map((p) => (
        <button key={p.key} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(p.label)}
          className="rounded-full border border-primary/50 bg-blue-50 px-2 py-0.5 text-xs text-blue-900 hover:bg-blue-100 dark:bg-blue-500/10 dark:text-blue-200">
          + {p.label}
        </button>
      ))}
    </div>
  );
}

/** Text inputs that remember which one was last focused, so a chip goes there. */
function useChipTarget(setValue) {
  const refs = useRef({});
  const last = useRef(null);
  const bind = (key) => ({ ref: (el) => { refs.current[key] = el; }, onFocus: () => { last.current = key; } });
  const pick = (label, fallbackKey, values) => {
    const key = last.current || fallbackKey;
    const el = refs.current[key];
    const { value, cursor } = insertAt(values[key] || "", el?.selectionStart, el?.selectionEnd, label);
    setValue(key, value);
    requestAnimationFrame(() => { if (el) { el.focus(); el.setSelectionRange(cursor, cursor); } });
  };
  return { bind, pick };
}

// ---------------------------------------------------------------- preview
function Preview({ rule, channel, section, followup, sampleTime }) {
  const { settings: site } = useBranding();
  const { platform } = useNamaz();
  const r = normalizeRule({ ...codedRow(rule, TEXT_FIELDS), id: rule.id || "preview" });
  const payload = {
    prayer: basePrayer(r.prayer), prayer_key: r.prayer, prayer_time: (sampleTime || new Date()).toISOString(), timezone: TZ,
    minutes: ruleOffsets(r)[0], date: new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date()), language: "bn",
    location: r.rule_type === "jamaat" ? "আপনার মসজিদ" : "ঢাকা", followup: Boolean(followup),
  };
  const msg = renderRuleMessage(r, payload, { siteUrl: window.location.origin, actionUrls: { prayed: "#", snooze: "#", later: "#", done: "#" }, unsubscribeUrl: "#", manageUrl: "#", brand: emailBrand({ site, platform: platform?.branding, siteUrl: window.location.origin }), section: followup ? codedRow(section || {}, FOLLOW_FIELDS) : null });
  if (channel === "email") {
    return (
      <div>
        <p className="mb-1 text-xs text-gray-500">বিষয়: <span className="font-medium text-gray-800 dark:text-slate-100">{msg.subject}</span></p>
        <iframe title="জিমেইল প্রিভিউ" className="h-80 w-full rounded-xl border border-gray-200 bg-white dark:border-slate-700" sandbox="" srcDoc={msg.html} />
      </div>
    );
  }
  const btns = [...(r.adhan_play !== "none" && !followup ? [{ label: "আজান শুনুন" }] : []), ...msg.buttons].slice(0, 2);
  return (
    <div className="max-w-md rounded-xl border border-gray-200 bg-white p-3 shadow-sm dark:border-slate-700 dark:bg-slate-900">
      <div className="flex gap-2"><img src="/namaz-icon-192.png" alt="" className="h-8 w-8 rounded" /><div className="min-w-0"><p className="text-sm font-semibold">{msg.title}</p><p className="whitespace-pre-line text-xs text-gray-600 dark:text-slate-300">{msg.body}</p></div></div>
      {btns.length > 0 && <div className="mt-2 flex gap-2 border-t border-gray-100 pt-2 text-xs font-medium text-primary dark:border-slate-700">{btns.map((b, i) => <span key={i} className="rounded px-2 py-1">{b.label}</span>)}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- message editor
function MessageEditor({ initial, channel, onCancel, onSaved, defaultAdhan, todayBase }) {
  const { supabase, user } = useNamaz();
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const chips = useChipTarget((key, value) => set({ [key]: value }));
  const coded = codedRow(f, TEXT_FIELDS);
  const errs = validateRule({ ...coded, offset_minutes: Number(f.offset_minutes), repeat_count: Number(f.repeat_count), repeat_interval_minutes: Number(f.repeat_interval_minutes) });
  const setBtn = (i, patch) => set({ buttons: f.buttons.map((b, j) => (j === i ? { ...b, ...patch } : b)) });
  const actions = sectionButtonActions(f.prayer);
  const sendTimes = todayBase && f.rule_type === "waqt" ? ruleOffsets(coded).map((m) => clock(new Date(todayBase.getTime() + m * 60000))) : [];

  const save = async () => {
    if (errs.length) return toast.error(errs[0]);
    setBusy(true);
    const n = normalizeRule(coded);
    const row = { prayer: n.prayer, rule_type: n.rule_type, channels: [channel], offset_minutes: n.offset_minutes, repeat_count: n.repeat_count,
      repeat_interval_minutes: n.repeat_interval_minutes, title: n.title, body: n.body, nasihat: n.nasihat || null,
      email_subject: channel === "email" ? (n.email_subject || null) : null,
      buttons: n.buttons, adhan_audio_url: n.adhan_audio_url || null, adhan_play: channel === "push" ? n.adhan_play : "none", is_active: n.is_active };
    const q = f.id ? supabase.from("notification_rules").update(row).eq("id", f.id) : supabase.from("notification_rules").insert({ ...row, created_by: user?.id });
    const { error } = await q;
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("মেসেজ সংরক্ষণ হয়েছে। অপেক্ষমাণ মেসেজ নতুন লেখায় বদলে যাবে।");
    onSaved();
  };
  const test = async () => {
    if (errs.length) return toast.error(errs[0]);
    setBusy(true);
    try { await callAdmin(supabase, { action: "test_rule", rule: { ...coded, channels: [channel], id: f.id || undefined } }); toast.success(`আপনাকে টেস্ট পাঠানো হয়েছে (${TAB_BN[channel]})`); }
    catch (e) { toast.error(e.message); }
    setBusy(false);
  };

  return (
    <Card className="border-2 border-primary/40">
      <SectionTitle>{f.id ? "মেসেজ এডিট" : "নতুন মেসেজ"} · {SECTION_BN[f.prayer]} · {TAB_BN[channel]}</SectionTitle>

      <p className="mb-2 text-sm font-semibold">কখন যাবে</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {f.prayer !== "iftar" && (
          <Field label="কোন সময় থেকে হিসাব">
            <select className={inputCls} value={f.rule_type} onChange={(e) => set({ rule_type: e.target.value })}>
              <option value="waqt">ওয়াক্ত শুরুর সময়</option>
              <option value="jamaat">মসজিদের জামাতের সময়</option>
            </select>
          </Field>
        )}
        <Field label="কত মিনিট আগে/পরে শুরু">
          <div className="flex gap-2">
            <select className={inputCls} value={Number(f.offset_minutes) < 0 ? "before" : Number(f.offset_minutes) > 0 ? "after" : "at"}
              onChange={(e) => { const m = Math.abs(Number(f.offset_minutes)) || 10; set({ offset_minutes: e.target.value === "at" ? 0 : e.target.value === "before" ? -m : m }); }}>
              <option value="before">আগে</option><option value="at">ঠিক সময়ে</option><option value="after">পরে</option>
            </select>
            {Number(f.offset_minutes) !== 0 && <input type="number" min="1" max="240" aria-label="মিনিট" className={inputCls} value={Math.abs(Number(f.offset_minutes))}
              onChange={(e) => set({ offset_minutes: (Number(f.offset_minutes) < 0 ? -1 : 1) * Math.min(240, Math.abs(Number(e.target.value) || 0)) })} />}
          </div>
        </Field>
        <Field label="দিনে কতবার"><input type="number" min="1" max="30" className={inputCls} value={f.repeat_count} onChange={(e) => set({ repeat_count: e.target.value })} /></Field>
        <Field label="কত মিনিট পরপর"><input type="number" min="1" max="180" className={inputCls} disabled={Number(f.repeat_count) <= 1} value={f.repeat_interval_minutes} onChange={(e) => set({ repeat_interval_minutes: e.target.value })} /></Field>
      </div>
      <p className="mt-2 rounded-lg bg-blue-50 p-2 text-xs text-blue-800 dark:bg-blue-500/10 dark:text-blue-200">
        {timingText(coded)}।{sendTimes.length > 0 && <> আজ (ঢাকা) পাঠানোর সময়: <strong>{sendTimes.join(", ")}</strong>।</>}
        {f.rule_type === "jamaat" && " প্রত্যেক ব্যবহারকারীর মসজিদের (না থাকলে ডিফল্ট মসজিদের) জামাতের সময় ধরে হিসাব হবে।"}
        {f.prayer === "jumuah" && " শুধু শুক্রবারে যাবে; সেদিন একই ধরনের যোহরের মেসেজ যাবে না।"}
        {f.prayer === "iftar" && " শুধু রমজানে, আর যারা ইফতার রিমাইন্ডার চালু রেখেছেন তারা পাবেন।"}
      </p>

      <p className="mb-2 mt-4 text-sm font-semibold">লেখা</p>
      <VarChips onPick={(label) => chips.pick(label, "body", f)} />
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <Field label="শিরোনাম"><input {...chips.bind("title")} className={inputCls} maxLength={120} value={f.title} onChange={(e) => set({ title: e.target.value })} /></Field>
        {channel === "email"
          ? <Field label="জিমেইলের সাবজেক্ট" hint="খালি রাখলে শিরোনামই সাবজেক্ট হবে"><input {...chips.bind("email_subject")} className={inputCls} maxLength={200} value={f.email_subject || ""} onChange={(e) => set({ email_subject: e.target.value })} /></Field>
          : <div />}
        <Field label="মূল লেখা"><textarea {...chips.bind("body")} rows={3} className={inputCls} value={f.body} onChange={(e) => set({ body: e.target.value })} /></Field>
        <Field label="নসিহত (ঐচ্ছিক)" hint={channel === "email" ? "জিমেইলে আলাদা বক্সে দেখাবে" : "মূল লেখা খালি থাকলে নসিহত দেখাবে"}><textarea {...chips.bind("nasihat")} rows={3} className={inputCls} value={f.nasihat || ""} onChange={(e) => set({ nasihat: e.target.value })} /></Field>
      </div>

      <p className="mb-2 mt-4 text-sm font-semibold">বাটন (সর্বোচ্চ ২টি)</p>
      {f.buttons.map((b, i) => (
        <div key={i} className="mb-2 grid gap-2 rounded-xl border border-gray-100 p-2 sm:grid-cols-[1fr_1.4fr_1fr_auto] dark:border-slate-700">
          <input className={inputCls} placeholder="বাটনের লেখা" aria-label="বাটনের লেখা" maxLength={40} value={b.label} onChange={(e) => setBtn(i, { label: e.target.value })} />
          <select className={inputCls} aria-label="বাটনের কাজ" value={b.action} onChange={(e) => setBtn(i, { action: e.target.value })}>{actions.map((k) => <option key={k} value={k}>{ACTION_BN[k]}</option>)}</select>
          {b.action === "link" ? <input className={inputCls} placeholder="/namaz/tracker বা https://…" value={b.url || ""} onChange={(e) => setBtn(i, { url: e.target.value })} />
            : b.action === "snooze" ? <input type="number" min="1" max="120" className={inputCls} title="কত মিনিট পরে" value={b.snooze_minutes ?? DEFAULT_SNOOZE_MINUTES} onChange={(e) => setBtn(i, { snooze_minutes: Number(e.target.value) })} />
            : <span className="self-center text-xs text-gray-500">{b.action === "later" ? "ফলো-আপের লেখা ও সময় নিচের “পড়ে নিব” অংশে।" : ""}</span>}
          <Button variant="ghost" className="text-red-600" aria-label="বাটন সরান" onClick={() => set({ buttons: f.buttons.filter((_, j) => j !== i) })}><FiX aria-hidden /></Button>
        </div>
      ))}
      {f.buttons.length < 2 && <Button variant="outline" className="!min-h-0 !py-1 text-sm" onClick={() => set({ buttons: [...f.buttons, { label: "", action: "link", url: "/namaz" }] })}>+ বাটন</Button>}

      {channel === "push" && (
        <>
          <p className="mb-2 mt-4 text-sm font-semibold">আজান</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="আজানের অডিও (আপলোড, শুনুন, বাছাই করুন)"><AdhanAudioPicker value={f.adhan_audio_url || ""} onChange={(v) => set({ adhan_audio_url: v })} defaultUrl={defaultAdhan} /></Field>
            <Field label="আজান কখন বাজবে"><select className={inputCls} value={f.adhan_play} onChange={(e) => set({ adhan_play: e.target.value })}>{ADHAN_PLAY.map((k) => <option key={k} value={k}>{PLAY_BN[k]}</option>)}</select></Field>
          </div>
          {f.adhan_play !== "none" && <p className="mt-1 text-xs text-blue-700 dark:text-blue-300">পোর্টাল খোলা থাকলে আজান নিজে থেকে বাজে। পোর্টাল বা ব্রাউজার বন্ধ থাকলে ওয়েব নোটিফিকেশন নিজের অডিও বাজাতে পারে না: ফোনের সাধারণ শব্দ হবে, “আজান শুনুন” চাপলে আজান বাজবে। বন্ধ অবস্থায় আজান বাজাতে Android অ্যাপ লাগবে।</p>}
        </>
      )}

      <Toggle label="এই মেসেজ চালু" checked={f.is_active !== false} onChange={(v) => set({ is_active: v })} />
      <div className="mt-3"><p className="mb-2 text-sm font-semibold">প্রিভিউ</p><Preview rule={f} channel={channel} sampleTime={todayBase} /></div>
      {errs.length > 0 && <div className="mt-3"><Notice tone="red">{errs.join(" · ")}</Notice></div>}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button onClick={save} disabled={busy}>{busy ? "…" : "সংরক্ষণ"}</Button>
        <Button variant="outline" onClick={test} disabled={busy}><FiSend aria-hidden /> আমাকে টেস্ট পাঠাও</Button>
        <Button variant="ghost" onClick={onCancel}>বাতিল</Button>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- "পড়ে নিব" follow-up
function FollowupCard({ section, channel, row, onSaved, sampleRule, todayBase }) {
  const { supabase, user } = useNamaz();
  const [f, setF] = useState(() => friendlyRow(row || {}, FOLLOW_FIELDS));
  const [busy, setBusy] = useState(false);
  useEffect(() => { setF(friendlyRow(row || {}, FOLLOW_FIELDS)); }, [row]);
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const chips = useChipTarget((key, value) => set({ [key]: value }));
  const save = async () => {
    const c = codedRow(f, FOLLOW_FIELDS);
    const count = Math.min(12, Math.max(1, Math.round(Number(c.followup_count) || 3)));
    const interval = Math.min(180, Math.max(5, Math.round(Number(c.followup_interval_minutes) || 20)));
    setBusy(true);
    const { error } = await supabase.from("notification_sections").upsert({
      section, channel, followup_enabled: Boolean(c.followup_enabled), followup_title: c.followup_title || null, followup_body: c.followup_body || null,
      followup_nasihat: c.followup_nasihat || null, followup_email_subject: channel === "email" ? (c.followup_email_subject || null) : null,
      followup_count: count, followup_interval_minutes: interval, updated_by: user?.id,
    }, { onConflict: "section,channel" });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("“পড়ে নিব” সংরক্ষণ হয়েছে"); onSaved();
  };
  const test = async () => {
    if (!sampleRule) return toast.error("আগে এই ট্যাবে “পড়ে নিব” বাটনসহ একটি মেসেজ রাখুন");
    try { await callAdmin(supabase, { action: "test_rule", rule: { ...sampleRule, channels: [channel] }, followup: true }); toast.success("সংরক্ষিত ফলো-আপ আপনাকে টেস্ট হিসেবে পাঠানো হয়েছে"); }
    catch (e) { toast.error(e.message); }
  };
  return (
    <Card>
      <SectionTitle>“পড়ে নিব” চাপলে</SectionTitle>
      <p className="mb-2 text-xs text-gray-500">কেউ “পড়ে নিব” চাপলে এই ওয়াক্তের বাকি সাধারণ মেসেজ থামে, আর নিচের ফলো-আপ মেসেজ যায়। ওয়াক্ত শেষ হলে বা “পড়েছি” চাপলে ফলো-আপ নিজে থেকে বন্ধ হয়।</p>
      <Toggle label="ফলো-আপ চালু" checked={Boolean(f.followup_enabled)} onChange={(v) => set({ followup_enabled: v })} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="কতবার (১–১২)"><input type="number" min="1" max="12" className={inputCls} value={f.followup_count ?? 3} onChange={(e) => set({ followup_count: e.target.value })} /></Field>
        <Field label="কত মিনিট পরপর (৫–১৮০)"><input type="number" min="5" max="180" className={inputCls} value={f.followup_interval_minutes ?? 20} onChange={(e) => set({ followup_interval_minutes: e.target.value })} /></Field>
      </div>
      <div className="mt-2"><VarChips onPick={(label) => chips.pick(label, "followup_body", f)} /></div>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <Field label="ফলো-আপের শিরোনাম"><input {...chips.bind("followup_title")} className={inputCls} value={f.followup_title || ""} onChange={(e) => set({ followup_title: e.target.value })} /></Field>
        {channel === "email" ? <Field label="জিমেইলের সাবজেক্ট"><input {...chips.bind("followup_email_subject")} className={inputCls} value={f.followup_email_subject || ""} onChange={(e) => set({ followup_email_subject: e.target.value })} /></Field> : <div />}
        <Field label="ফলো-আপের লেখা"><textarea {...chips.bind("followup_body")} rows={3} className={inputCls} value={f.followup_body || ""} onChange={(e) => set({ followup_body: e.target.value })} /></Field>
        <Field label="ফলো-আপের নসিহত"><textarea {...chips.bind("followup_nasihat")} rows={3} className={inputCls} value={f.followup_nasihat || ""} onChange={(e) => set({ followup_nasihat: e.target.value })} /></Field>
      </div>
      {sampleRule && <div className="mt-3"><p className="mb-2 text-sm font-semibold">প্রিভিউ</p><Preview rule={friendlyRow(sampleRule, TEXT_FIELDS)} channel={channel} followup section={f} sampleTime={todayBase} /></div>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button onClick={save} disabled={busy}>{busy ? "…" : "সংরক্ষণ"}</Button>
        <Button variant="outline" onClick={test}><FiSend aria-hidden /> আমাকে টেস্ট পাঠাও</Button>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- section page
export default function WaqtAdmin() {
  const { section } = useParams();
  const [params, setParams] = useSearchParams();
  const channel = params.get("tab") === "email" ? "email" : "push";
  const { supabase, user } = useNamaz();
  const [settings, setSettings] = useState({});
  const [rules, setRules] = useState([]);
  const [sections, setSections] = useState([]);
  const [editing, setEditing] = useState(null);
  const [statsKey, setStatsKey] = useState(0);
  const load = useCallback(async () => {
    const [{ data: r, error }, { data: s }, { data: p }] = await Promise.all([
      supabase.from("notification_rules").select("*").eq("prayer", section).order("sort_order").order("created_at"),
      supabase.from("notification_sections").select("*"),
      supabase.from("platform_settings").select("*"),
    ]);
    if (error) toast.error(error.message);
    setRules(r || []); setSections(s || []);
    setSettings(Object.fromEntries((p || []).map((x) => [x.key, x.value])));
  }, [supabase, section]);
  useEffect(() => { setEditing(null); load(); }, [load, channel]);
  const todayTimes = useTodayTimes(settings);
  if (!SECTIONS.includes(section)) return <Navigate to="/namaz/admin/waqt/fajr" replace />;

  const row = sections.find((x) => x.section === section && x.channel === channel) || null;
  const tabOn = row ? row.is_enabled !== false : true;
  const list = rules.filter((r) => (r.channels || []).includes(channel));
  const todayBase = todayTimes?.[basePrayer(section)] || null;
  const defaultAdhan = settings.adhan?.audio_url || "/namaz-adhan.mp3";
  const sampleRule = list.find((r) => (r.buttons || []).some((b) => b.action === "later")) || null;

  // One tap: three messages at 15 and 5 minutes before the jamaat and at the jamaat time.
  const addPreset = async () => {
    if (!confirm(`${SECTION_BN[section]} · ${TAB_BN[channel]}: জামাতের ১৫ মিনিট আগে, ৫ মিনিট আগে এবং জামাতের সময় — এই ৩টি মেসেজ যোগ হবে (চালু অবস্থায়)। এগিয়ে যাবেন?`)) return;
    const name = "{{prayer}}";
    const rows = [
      [-15, `${name}-এর জামাত ১৫ মিনিট পর`, `আসসালামু আলাইকুম, আমি নামাজ পোর্টাল থেকে বলছি। ${name}-এর জামাত {{time}}-এ, আর ১৫ মিনিট বাকি। অজু করে প্রস্তুত হয়ে নিন।`],
      [-5, `${name}-এর জামাত ৫ মিনিট পর`, `${name}-এর জামাত {{time}}-এ, আর মাত্র ৫ মিনিট। মসজিদের দিকে রওনা দিন।`],
      [0, `${name}-এর জামাত শুরু হচ্ছে`, `${name}-এর জামাত এখন ({{time}})। আল্লাহ কবুল করুন।`],
    ].map(([off, title, body], i) => ({
      prayer: section, rule_type: "jamaat", channels: [channel], offset_minutes: off, repeat_count: 1, repeat_interval_minutes: 5,
      title, body, nasihat: null, email_subject: channel === "email" ? title : null,
      buttons: defaultButtons(section), adhan_audio_url: null, adhan_play: "none", is_active: true, sort_order: 100 + i, created_by: user?.id,
    }));
    const { error } = await supabase.from("notification_rules").insert(rows);
    if (error) return toast.error(error.message);
    toast.success("৩টি মেসেজ যোগ হয়েছে; ইঞ্জিন পরের ১০ মিনিটের মধ্যে সময়সূচিতে তুলবে।"); load(); setStatsKey((k) => k + 1);
  };

  const setTab = async (v) => {
    const { error } = await supabase.from("notification_sections").upsert({ section, channel, is_enabled: v }, { onConflict: "section,channel" });
    if (error) return toast.error(error.message);
    toast.success(v ? "চালু হয়েছে" : "বন্ধ হয়েছে; অপেক্ষমাণ মেসেজও যাবে না"); load();
  };
  const toggle = async (r, v) => { const { error } = await supabase.from("notification_rules").update({ is_active: v }).eq("id", r.id); if (error) toast.error(error.message); else load(); };
  const copy = async (r) => {
    const { error } = await supabase.from("notification_rules").insert(copyRuleRow(r));
    if (error) toast.error(error.message); else { toast.success("কপি তৈরি হয়েছে (বন্ধ অবস্থায়)। এডিট করে চালু করুন।"); load(); }
  };
  const remove = async (r) => {
    if (!window.confirm(`"${r.title}" মেসেজটি ডিলিট করবেন? এর অপেক্ষমাণ মেসেজও বাতিল হবে।`)) return;
    const { error } = await supabase.from("notification_rules").delete().eq("id", r.id);
    if (error) toast.error(error.message); else { toast.success("ডিলিট হয়েছে"); load(); }
  };
  const sendNow = async (r) => {
    if (!window.confirm(`"${r.title}" এখনই সব ব্যবহারকারীকে ${TAB_BN[channel]}-এ পাঠাবেন?`)) return;
    try { const out = await callAdmin(supabase, { action: "send_rule_now", rule_id: r.id }); toast.success(`${bn(out.queued)}টি মেসেজ পাঠানোর জন্য রাখা হয়েছে; এক মিনিটের মধ্যে যাবে।`); }
    catch (e) { toast.error(e.message); }
  };
  const testSaved = async (r) => {
    try { await callAdmin(supabase, { action: "test_rule", rule: r }); toast.success("আপনাকে টেস্ট পাঠানো হয়েছে"); }
    catch (e) { toast.error(e.message); }
  };

  // Today's send times for this tab (waqt-based messages; jamaat ones depend on each mosque).
  const today = [];
  const applies = section === "iftar" ? isRamadanToday(settings.ramadan) : section === "jumuah" ? isFridayToday() : true;
  for (const r of list.filter((x) => x.is_active)) {
    if (r.rule_type === "jamaat") { today.push({ id: r.id, title: r.title, jamaat: true }); continue; }
    if (!todayBase) continue;
    for (const m of ruleOffsets(r)) today.push({ id: r.id, title: r.title, at: new Date(todayBase.getTime() + m * 60000) });
  }
  today.sort((a, b) => (a.at?.getTime() || 9e15) - (b.at?.getTime() || 9e15));

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-bold">{SECTION_BN[section]}</h2>
          {todayBase && <span className="text-sm text-gray-500">আজ {section === "iftar" ? "ইফতার" : "ওয়াক্ত শুরু"} (ঢাকা): <strong>{clock(todayBase)}</strong></span>}
        </div>
        <div role="tablist" className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-gray-100 p-1 dark:bg-slate-900">
          {["push", "email"].map((c) => (
            <button key={c} role="tab" aria-selected={channel === c} type="button" onClick={() => setParams(c === "email" ? { tab: "email" } : {})}
              className={`rounded-lg px-3 py-2 text-sm font-medium ${channel === c ? "bg-white text-primary shadow dark:bg-slate-700" : "text-gray-600 dark:text-slate-300"}`}>
              <span className="inline-flex items-center gap-1.5">{c === "push" ? <><FiBell aria-hidden /> নোটিফিকেশন</> : <><FiMail aria-hidden /> জিমেইল</>}</span>
            </button>
          ))}
        </div>
        <Toggle label={`${SECTION_BN[section]}-এর ${TAB_BN[channel]} চালু`} description={tabOn ? "চালু মেসেজগুলো নির্ধারিত সময়ে যাবে।" : "বন্ধ: এই ট্যাবের কোনো মেসেজ যাবে না।"} checked={tabOn} onChange={setTab} />
        {section === "iftar" && !isRamadanToday(settings.ramadan) && <Notice tone="blue">এখন রমজান মোড বন্ধ বা তারিখের বাইরে, তাই ইফতারের মেসেজ যাবে না। <Link className="underline" to="/namaz/admin/ramadan">রমজান সেটিংস</Link></Notice>}
      </Card>

      <Card>
        <SectionTitle>আজকের পাঠানোর সময়</SectionTitle>
        {!applies ? <p className="text-sm text-gray-500">{section === "jumuah" ? "আজ শুক্রবার নয়।" : "আজ ইফতারের মেসেজ যাবে না।"}</p>
          : !tabOn ? <p className="text-sm text-gray-500">এই ট্যাব বন্ধ।</p>
          : !today.length ? <p className="text-sm text-gray-500">আজ কোনো মেসেজ নেই (চালু মেসেজ নেই)।</p>
          : (
            <ul className="flex flex-wrap gap-2 text-sm">
              {today.map((t, i) => (
                <li key={i} className="rounded-lg border border-gray-200 px-2 py-1 dark:border-slate-700"><strong>{t.jamaat ? "জামাত অনুযায়ী" : clock(t.at)}</strong> · <span className="text-gray-600 dark:text-slate-300">{toFriendly(t.title)}</span></li>
              ))}
            </ul>
          )}
        <p className="mt-2 text-xs text-gray-500">ঢাকার ডিফল্ট লোকেশন ধরে দেখানো; প্রত্যেক ব্যবহারকারীর নিজের এলাকার ওয়াক্ত ধরে আসল সময় হিসাব হয়।</p>
      </Card>

      {editing ? (
        <MessageEditor key={editing.id || "new"} initial={editing} channel={channel} defaultAdhan={defaultAdhan} todayBase={todayBase}
          onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); load(); setStatsKey((k) => k + 1); }} />
      ) : (
        <Card>
          <SectionTitle right={<span className="flex flex-wrap gap-2">
            {section !== "iftar" && <Button variant="outline" onClick={addPreset}>১৫ / ৫ মিনিট আগে + জামাতের সময়</Button>}
            <Button onClick={() => setEditing(blankRule(section, channel))}>+ নতুন মেসেজ</Button>
          </span>}>মেসেজ</SectionTitle>
          {!list.length && <p className="text-sm text-gray-500">এখনো কোনো মেসেজ নেই।</p>}
          <ul className="divide-y divide-gray-100 dark:divide-slate-700">
            {list.map((r) => (
              <li key={r.id} className="py-3">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{toFriendly(r.title)} {!r.is_active && <span className="ms-1 rounded bg-gray-100 px-1.5 text-xs text-gray-500 dark:bg-slate-800">বন্ধ</span>}</p>
                    <p className="text-xs text-gray-500">{timingText(r)}{r.adhan_play !== "none" && channel === "push" ? ` · আজান: ${PLAY_BN[r.adhan_play]}` : ""}{r.sort_order === 90 ? " · পুরনো নিয়ম থেকে আনা" : ""}</p>
                  </div>
                  <input type="checkbox" className="toggle toggle-primary toggle-sm mt-1" checked={r.is_active} onChange={(e) => toggle(r, e.target.checked)} aria-label="চালু/বন্ধ" />
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  <Button variant="outline" className="!min-h-0 !py-1 text-xs" onClick={() => setEditing(friendlyRow({ ...r, nasihat: r.nasihat || "", email_subject: r.email_subject || "", adhan_audio_url: r.adhan_audio_url || "" }, TEXT_FIELDS))}>এডিট</Button>
                  <Button variant="outline" className="!min-h-0 !py-1 text-xs" onClick={() => copy(r)}>কপি</Button>
                  <Button variant="outline" className="!min-h-0 !py-1 text-xs" onClick={() => testSaved(r)}><FiSend aria-hidden /> আমাকে টেস্ট</Button>
                  <Button variant="outline" className="!min-h-0 !py-1 text-xs" onClick={() => sendNow(r)}><FiPlayCircle aria-hidden /> এখনই সবাইকে</Button>
                  <Button variant="ghost" className="!min-h-0 !py-1 text-xs text-red-600" onClick={() => remove(r)}>ডিলিট</Button>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-gray-500">একই মেসেজ একজনের কাছে দুবার যায় না; ব্যর্থ হলে আবার চেষ্টা হয়। এডিট বা ডিলিট করলে অপেক্ষমাণ মেসেজও বদলে যায়।</p>
        </Card>
      )}

      {section !== "iftar" && <FollowupCard section={section} channel={channel} row={row} onSaved={load} sampleRule={sampleRule} todayBase={todayBase} />}
      {channel === "email" && <EmailStats settings={settings} reloadKey={statsKey} saveSetting={async (key, value, isPublic) => {
        const { error } = await supabase.from("platform_settings").upsert({ key, value, is_public: isPublic }, { onConflict: "key" });
        if (error) toast.error(error.message); else { toast.success("সংরক্ষণ হয়েছে"); load(); setStatsKey((k) => k + 1); }
      }} />}
    </div>
  );
}
