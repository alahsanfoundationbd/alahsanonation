import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { Link } from "react-router-dom";
import { useNamaz } from "../context/NamazContext";
import { Button, Card, Field, Notice, SectionTitle, Toggle, inputCls } from "../components/ui";
import OneTapReminder from "../components/OneTapReminder";
import { isNativeApp } from "../../native/platform";
import MyStateCard from "../components/MyStateCard";
import { useJamaat, announceJamaatChange } from "../hooks/useJamaat";
import { BD_DISTRICTS, BD_DIVISIONS } from "../data/bangladesh";
import { zonedDateString } from "../lib/prayer";
import { adhanSoundOn, adhanUrl, playAdhan, setAdhanSound, stopAdhan } from "../lib/adhan";

/**
 * Reminders, kept to what a user actually needs:
 *  1. one "Allow" button (the browser asks for notification permission once);
 *  2. their district (prayer times) and their mosque (adhan and jamaat times);
 *  3. optionally, a copy by email (Gmail).
 * Everything else (how often, from when, adhan time, jamaat time) is set by the admin.
 */
const Notifications = () => {
  const { lang, user, supabase, platform, activeLocation, addLocation, timeZone } = useNamaz();
  const L = (bn, en) => (lang === "en" ? en : bn);
  const today = zonedDateString(new Date(), timeZone);
  const jamaat = useJamaat(today);

  const [mosques, setMosques] = useState([]);
  const [mosqueId, setMosqueId] = useState("");
  const [division, setDivision] = useState("");
  const [district, setDistrict] = useState("");
  const [prefs, setPrefs] = useState(null);
  const [soundOn, setSoundOn] = useState(adhanSoundOn());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = BD_DISTRICTS.find((x) => x.name === activeLocation?.district || x.name === activeLocation?.city);
    if (d) { setDivision(d.division); setDistrict(d.name); }
  }, [activeLocation]);

  useEffect(() => {
    if (!supabase) return;
    supabase.from("mosques").select("id,name,area,is_default").eq("is_active", true).order("name").then(({ data }) => setMosques(data || []));
    if (user) supabase.from("notification_preferences").select("*").eq("user_id", user.id).maybeSingle().then(({ data }) => setPrefs(data || {}));
  }, [supabase, user]);
  useEffect(() => { setMosqueId(jamaat.jp?.mosque_id || ""); }, [jamaat.jp?.mosque_id]);

  const districts = useMemo(() => BD_DISTRICTS.filter((d) => d.division === division).sort((a, b) => a.name.localeCompare(b.name)), [division]);
  const defaultMosque = mosques.find((m) => m.is_default) || null;

  const saveDistrict = async (name) => {
    setDistrict(name);
    const d = BD_DISTRICTS.find((x) => x.name === name);
    if (!d) return;
    const div = BD_DIVISIONS.find((x) => x.id === d.division);
    try {
      await addLocation({
        label: lang === "en" ? `${d.name}, Bangladesh` : `${d.bn}, বাংলাদেশ`, city: d.name, district: d.name, division: div?.name,
        country: "Bangladesh", country_code: "BD", latitude: d.lat, longitude: d.lng, timezone: "Asia/Dhaka", source: "manual",
      }, true);
      toast.success(L("জেলা সংরক্ষণ হয়েছে, নামাজের সময় এই জেলা অনুযায়ী দেখাবে", "District saved; prayer times now follow it"));
    } catch (e) { toast.error(e?.message || L("সমস্যা হয়েছে", "Something went wrong")); }
  };

  const saveMosque = async (id) => {
    setMosqueId(id);
    if (!user) return;
    const { error } = await supabase.from("jamaat_preferences").upsert({ user_id: user.id, mosque_id: id || null }, { onConflict: "user_id" });
    if (error) return toast.error(error.message);
    toast.success(L("মসজিদ সংরক্ষণ হয়েছে", "Mosque saved"));
    announceJamaatChange(); jamaat.reload();
  };

  const setEmail = async (on) => {
    setBusy(true);
    const row = { user_id: user.id, email_enabled: on };
    if (on) row.email_consent_at = prefs?.email_consent_at || new Date().toISOString();
    const { data, error } = await supabase.from("notification_preferences").upsert(row, { onConflict: "user_id" }).select().maybeSingle();
    setBusy(false);
    if (error) return toast.error(error.message);
    setPrefs(data || { ...prefs, ...row });
    toast.success(on ? L("আজানের সময় ইমেইলেও বার্তা যাবে", "You'll also get an email at the adhan") : L("ইমেইল বন্ধ করা হলো", "Email turned off"));
  };

  const sendTest = async () => {
    setBusy(true);
    const { error } = await supabase.functions.invoke("notification-test", { body: { language: lang === "en" ? "en" : "bn" } });
    setBusy(false);
    if (error) return toast.error(error.message || L("সমস্যা হয়েছে", "Something went wrong"));
    toast.success(L("পরীক্ষামূলক নোটিফিকেশন পাঠানো হয়েছে, কয়েক সেকেন্ডের মধ্যে আসবে", "Test sent; it should arrive within seconds"));
  };
  const testAdhan = async () => {
    if (!(await playAdhan(adhanUrl(platform)))) toast.error(L("ব্রাউজার শব্দ চালাতে দেয়নি। আবার চাপুন।", "The browser blocked the sound. Tap again."));
  };
  const toggleSound = (v) => { setAdhanSound(v); setSoundOn(v); if (!v) stopAdhan(); };

  return (
    <>
      {platform.notifications_global?.paused && <Notice tone="gold">{L("অ্যাডমিন সাময়িকভাবে রিমাইন্ডার বন্ধ রেখেছেন।", "Reminders are paused by the administrator.")}</Notice>}
      <OneTapReminder jamaat={jamaat} />
      {isNativeApp() && (
        <Link to="/namaz/permissions" className="flex items-center justify-between rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm font-medium dark:border-slate-700 dark:bg-slate-900">
          <span>{L("অ্যাপের অনুমতি (নোটিফিকেশন, অ্যালার্ম, লোকেশন, ব্যাটারি)", "App permissions (notifications, alarms, location, battery)")}</span>
          <span aria-hidden="true" className="text-primary">›</span>
        </Link>
      )}

      <Card>
        <SectionTitle>{L("আমার জেলা ও মসজিদ", "My district and mosque")}</SectionTitle>
        <p className="mb-3 text-sm text-gray-600 dark:text-slate-300">
          {L("জেলা অনুযায়ী ওয়াক্তের সময় আসে। মসজিদ অনুযায়ী আজান ও জামাতের সময় আসে। নিজের মসজিদের জামাতের সময় নিজে দিতে চাইলে ", "Waqt times follow your district. Adhan and jamaat times follow your mosque. To set your own mosque's jamaat times, open ")}<Link to="/namaz/my-mosque" className="text-primary underline">{L("আমার মসজিদ", "My mosque")}</Link>{L(" পেজে যান।", ".")}
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={L("বিভাগ", "Division")}>
            <select className={inputCls} value={division} onChange={(e) => { setDivision(e.target.value); setDistrict(""); }}>
              <option value="">—</option>
              {BD_DIVISIONS.map((d) => <option key={d.id} value={d.id}>{lang === "en" ? d.name : d.bn}</option>)}
            </select>
          </Field>
          <Field label={L("জেলা", "District")}>
            <select className={inputCls} value={district} disabled={!division} onChange={(e) => saveDistrict(e.target.value)}>
              <option value="">—</option>
              {districts.map((d) => <option key={d.name} value={d.name}>{lang === "en" ? d.name : d.bn}</option>)}
            </select>
          </Field>
          <Field label={L("আমার মসজিদ", "My mosque")}>
            <select className={inputCls} value={mosqueId} disabled={!user} onChange={(e) => saveMosque(e.target.value)}>
              <option value="">{defaultMosque ? L(`অ্যাডমিনের নির্ধারিত (${defaultMosque.name})`, `Admin's default (${defaultMosque.name})`) : L("মসজিদ বেছে নিন", "Pick a mosque")}</option>
              {mosques.map((m) => <option key={m.id} value={m.id}>{m.name}{m.area ? ` (${m.area})` : ""}</option>)}
            </select>
          </Field>
        </div>
        {!user && <p className="mt-2 text-xs text-gray-500">{L("মসজিদ বেছে নিতে লগইন করুন।", "Sign in to pick a mosque.")}</p>}
      </Card>

      <MyStateCard />

      {user && prefs && (
        <Card>
          <SectionTitle>{L("ইমেইলেও বার্তা (ঐচ্ছিক)", "Also by email (optional)")}</SectionTitle>
          <Toggle
            label={L("আজানের সময় আমার ইমেইলে (Gmail) বার্তা পাঠান", "Email me (Gmail) at the adhan")}
            description={L(`${user.email || ""} ঠিকানায় প্রতি ওয়াক্তে একটি বার্তা যাবে। ইমেইল যাচাই করা থাকতে হবে।`, `One message per prayer to ${user.email || ""}. Your email must be verified.`)}
            checked={Boolean(prefs.email_enabled)} disabled={busy} onChange={setEmail} />
        </Card>
      )}

      {user && (
        <Card>
          <SectionTitle>{L("পরীক্ষা করুন", "Check it works")}</SectionTitle>
          <Toggle label={L("এই ফোনে আজানের শব্দ", "Adhan sound on this device")} checked={soundOn} onChange={toggleSound} />
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="outline" onClick={sendTest} disabled={busy}>{L("পরীক্ষামূলক নোটিফিকেশন", "Send a test notification")}</Button>
            <Button variant="ghost" onClick={testAdhan}>{L("আজান শুনে দেখুন", "Play the adhan")}</Button>
          </div>
          <p className="mt-3 text-xs text-gray-500 dark:text-slate-400">
            {L("অ্যাপ বন্ধ থাকলেও নোটিফিকেশন পেতে ব্রাউজারের মেনু থেকে \"Install app\" / \"হোম স্ক্রিনে যোগ করুন\" চাপুন (আইফোনে Safari → শেয়ার → Add to Home Screen)। নোটিফিকেশন না এলে ফোনের ব্যাটারি সেভার থেকে অ্যাপটি বাদ দিন।",
              "To get reminders while the app is closed, use the browser menu → \"Install app\" / \"Add to Home screen\" (iPhone: Safari → Share → Add to Home Screen). If nothing arrives, exclude the app from battery saver.")}
          </p>
        </Card>
      )}
    </>
  );
};
export default Notifications;
