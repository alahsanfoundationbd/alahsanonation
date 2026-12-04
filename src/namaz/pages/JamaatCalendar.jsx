import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useNamaz } from "../context/NamazContext";
import { Button, Card, Notice, SectionTitle, inputCls } from "../components/ui";
import { PRAYERS, computeMonth, zonedParts } from "../lib/prayer";
import { clock, prayerLabel, todayIn } from "../lib/format";
import { jamaatTimesForDay, mosqueForDate, pickMosque } from "../lib/jamaat";
import { localNumber, langMeta } from "../i18n";

/** Month view of a mosque's jamaat times, with the admin's date-wise changes. */
const JamaatCalendar = () => {
  const { lang, user, supabase, prayerOpts, timeZone, isAdmin } = useNamaz();
  const L = (bn, en) => (lang === "en" ? en : bn);
  const now = zonedParts(new Date(), timeZone);
  const [ym, setYm] = useState({ year: now.year, month: now.month });
  const [mosques, setMosques] = useState([]);
  const [mosqueId, setMosqueId] = useState("");
  const [calendar, setCalendar] = useState([]);
  const today = todayIn(timeZone);
  const first = `${ym.year}-${String(ym.month).padStart(2, "0")}-01`;
  const last = `${ym.year}-${String(ym.month).padStart(2, "0")}-${String(new Date(Date.UTC(ym.year, ym.month, 0)).getUTCDate()).padStart(2, "0")}`;

  useEffect(() => {
    if (!supabase) return;
    (async () => {
      const { data: m } = await supabase.from("mosques").select("id,name,area,jamaat_times,is_default").eq("is_active", true).order("name");
      setMosques(m || []);
      let pick = null;
      if (user) {
        const { data: jp } = await supabase.from("jamaat_preferences").select("mosque_id").eq("user_id", user.id).maybeSingle();
        pick = pickMosque(jp || {}, m || []);
      }
      pick = pick || (m || []).find((x) => x.is_default) || (m || [])[0];
      setMosqueId((cur) => cur || pick?.id || "");
    })();
  }, [supabase, user]);

  useEffect(() => {
    if (!supabase || !mosqueId) return;
    supabase.from("mosque_jamaat_calendar").select("mosque_id,jamaat_date,jamaat_times,note").eq("mosque_id", mosqueId)
      .gte("jamaat_date", first).lte("jamaat_date", last).then(({ data }) => setCalendar(data || []));
  }, [supabase, mosqueId, first, last]);

  const mosque = mosques.find((m) => m.id === mosqueId) || null;
  const rows = useMemo(() => {
    if (!mosque) return [];
    return computeMonth({ ...prayerOpts, year: ym.year, month: ym.month }).map(({ date, times }) => {
      const dm = mosqueForDate(mosque, calendar, date);
      const [y, m, d] = date.split("-").map(Number);
      const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
      const changed = calendar.find((c) => String(c.jamaat_date).slice(0, 10) === date);
      return { date, weekday, changed, jt: jamaatTimesForDay({ times, date, timeZone, weekday, mosque: dm }) };
    });
  }, [mosque, calendar, prayerOpts, ym, timeZone]);

  const shift = (n) => setYm(({ year, month }) => { const m = month + n; return { year: year + Math.floor((m - 1) / 12), month: ((m - 1 + 1200) % 12) + 1 }; });
  const title = new Intl.DateTimeFormat(langMeta(lang).locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(ym.year, ym.month - 1, 15)));
  const dayName = (wd) => new Intl.DateTimeFormat(langMeta(lang).locale, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2026, 0, 4 + wd)));

  return (
    <Card>
      <SectionTitle right={
        <div className="flex gap-2 print:hidden">
          <Button variant="outline" onClick={() => shift(-1)}>{L("আগের মাস", "Previous")}</Button>
          <Button variant="outline" onClick={() => shift(1)}>{L("পরের মাস", "Next")}</Button>
          <Button variant="ghost" onClick={() => window.print()}>{L("প্রিন্ট", "Print")}</Button>
          {isAdmin && (
            <Link to="/namaz/admin/jamaat-calendar" className="btn btn-sm rounded-xl bg-primary text-white hover:bg-primary/90">
              {L("জামাত এডিট করুন", "Edit jamaat")}
            </Link>
          )}
        </div>
      }>
        {L("জামাতের ক্যালেন্ডার", "Jamaat calendar")} — {title}
      </SectionTitle>
      {mosques.length === 0 ? <Notice tone="gold">{L("এখনো কোনো মসজিদ যোগ করা হয়নি। অ্যাডমিন মসজিদ যোগ করলে এখানে জামাতের সময় দেখা যাবে।", "No mosque has been added yet. Jamaat times show here once the admin adds one.")}</Notice> : (
        <>
          <select className={`${inputCls} mb-3 max-w-sm print:hidden`} value={mosqueId} onChange={(e) => setMosqueId(e.target.value)} aria-label={L("মসজিদ", "Mosque")}>
            {mosques.map((m) => <option key={m.id} value={m.id}>{m.name}{m.area ? ` (${m.area})` : ""}{m.is_default ? ` ★` : ""}</option>)}
          </select>
          <p className="mb-3 text-xs text-gray-500 dark:text-slate-400">{L("হলুদ দাগ দেওয়া দিনে অ্যাডমিন জামাতের সময় পরিবর্তন করেছেন। শুক্রবার যোহরের ঘরে জুমার সময় দেখানো হয়।", "Highlighted days have times changed by the admin. On Friday the Dhuhr column shows the Jumu'ah time.")}</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-gray-600 dark:border-slate-700 dark:text-slate-300">
                  <th className="p-2 text-start">{L("তারিখ", "Date")}</th>
                  {PRAYERS.map((p) => <th key={p} className="p-2 text-start">{prayerLabel(p, lang)}</th>)}
                  <th className="p-2 text-start">{L("নোট", "Note")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ date, weekday, changed, jt }) => (
                  <tr key={date} className={`border-b border-gray-100 dark:border-slate-800 ${date === today ? "font-semibold ring-2 ring-inset ring-primary/40" : ""} ${changed ? "bg-blue-50 dark:bg-blue-500/10" : ""}`}>
                    <td className="p-2">{localNumber(Number(date.slice(8)), lang)} <span className="text-xs text-gray-500">{dayName(weekday)}</span></td>
                    {PRAYERS.map((p) => <td key={p} className="p-2 tabular-nums">{jt[p] ? clock(jt[p], timeZone, lang) : "—"}{p === "dhuhr" && weekday === 5 && jt[p] ? <span className="ms-1 text-xs text-primary">({prayerLabel("jumuah", lang)})</span> : null}</td>)}
                    <td className="p-2 text-xs text-gray-600 dark:text-slate-300">{changed?.note || ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
};
export default JamaatCalendar;
