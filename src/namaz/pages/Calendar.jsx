import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { locationKey, useNamaz } from "../context/NamazContext";
import { Button, Card, SectionTitle } from "../components/ui";
import { computeMonth, zonedParts } from "../lib/prayer";
import { clock, hijriLabel, prayerLabel, todayIn } from "../lib/format";
import { localNumber, langMeta } from "../i18n";

const COLS = ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"];

const Calendar = () => {
  const { t, lang, prayerOpts, timeZone, settings, activeLocation, overrides, isAdmin } = useNamaz();
  const L = (bn, en) => (lang === "en" ? en : bn);
  // Cells the admin set in Admin -> Waqt calendar (for this area, or for every area).
  const myKey = locationKey(activeLocation);
  const edited = useMemo(() => {
    const set = new Set();
    for (const o of overrides || []) {
      if (!o.from_calendar || (o.location_key && o.location_key !== myKey)) continue;
      set.add(`${String(o.start_date).slice(0, 10)}:${o.prayer}`);
    }
    return set;
  }, [overrides, myKey]);
  const now = zonedParts(new Date(), timeZone);
  const [ym, setYm] = useState({ year: now.year, month: now.month });
  const rows = useMemo(() => computeMonth({ ...prayerOpts, year: ym.year, month: ym.month }), [prayerOpts, ym]);
  const today = todayIn(timeZone);
  const shift = (n) => setYm(({ year, month }) => {
    const m = month + n;
    return { year: year + Math.floor((m - 1) / 12), month: ((m - 1 + 1200) % 12) + 1 };
  });
  const title = new Intl.DateTimeFormat(langMeta(lang).locale, { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(ym.year, ym.month - 1, 15)));

  return (
    <Card>
      <SectionTitle right={
        <div className="flex gap-2 print:hidden">
          <Button variant="outline" onClick={() => shift(-1)}>{t("prev")}</Button>
          <Button variant="outline" onClick={() => shift(1)}>{t("next")}</Button>
          <Button variant="ghost" onClick={() => window.print()}>{t("print")}</Button>
          {isAdmin && (
            <Link to="/namaz/admin/settings/waqt-calendar" className="btn btn-sm rounded-xl bg-primary text-white hover:bg-primary/90">
              {L("ক্যালেন্ডার এডিট করুন", "Edit calendar")}
            </Link>
          )}
        </div>
      }>
        {t("monthlyCalendar")} — {title}
      </SectionTitle>
      <p className="mb-1 text-sm text-gray-500 dark:text-slate-400">{activeLocation.label || activeLocation.city} · {timeZone}</p>
      <p className="mb-3 text-xs text-gray-500 dark:text-slate-400">
        <span className="me-1 inline-block h-2 w-2 rounded-full bg-blue-500 align-middle" />
        {L("চিহ্নিত সময়গুলো অ্যাডমিন প্যানেল থেকে ঠিক করা।", "Marked times were set in the admin panel.")}{" "}
        <Link to="/namaz/jamaat" className="text-primary underline">{L("জামাতের সময় দেখুন →", "See jamaat times →")}</Link>
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-gray-200 text-start text-gray-600 dark:border-slate-700 dark:text-slate-300">
              <th className="p-2 text-start">{t("date")}</th>
              <th className="p-2 text-start">{t("hijri")}</th>
              {COLS.map((c) => <th key={c} className="p-2 text-start">{prayerLabel(c, lang)}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ date, times }) => (
              <tr key={date} className={`border-b border-gray-100 dark:border-slate-800 ${date === today ? "bg-blue-50 font-semibold dark:bg-blue-500/10" : ""}`}>
                <td className="p-2">{localNumber(Number(date.slice(8)), lang)}</td>
                <td className="p-2 text-gray-500 dark:text-slate-400">{hijriLabel(date, settings.hijri_offset_days, lang)}</td>
                {COLS.map((c) => (
                  <td key={c} className="p-2 tabular-nums">
                    {clock(times[c], timeZone, lang)}
                    {edited.has(`${date}:${c}`) && <span className="ms-1 inline-block h-2 w-2 rounded-full bg-blue-500 align-middle" title={L("অ্যাডমিন পরিবর্তিত", "Set by admin")} />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
};
export default Calendar;
