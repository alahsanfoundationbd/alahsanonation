import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import { useNamaz } from "../context/NamazContext";
import { Card, Notice, SectionTitle } from "../components/ui";
import { PRAYERS, addDays } from "../lib/prayer";
import { longDate, prayerLabel, todayIn } from "../lib/format";
import { localNumber } from "../i18n";

const STATUSES = [
  { key: "on_time", cls: "bg-blue-600" }, { key: "jamaat", cls: "bg-blue-900" }, { key: "late", cls: "bg-blue-400" },
  { key: "qada", cls: "bg-slate-500" }, { key: "missed", cls: "bg-red-500" },
];
const LABEL = { on_time: "onTime", jamaat: "jamaat", late: "late", qada: "qada", missed: "missed" };

const Tracker = () => {
  const { t, lang, user, supabase, timeZone } = useNamaz();
  const today = todayIn(timeZone);
  const [date, setDate] = useState(today);
  const [rows, setRows] = useState([]);
  const from = addDays(today, -29);

  const load = useCallback(async () => {
    if (!supabase || !user) return;
    const { data, error } = await supabase.from("prayer_tracking").select("prayer_date,prayer,status")
      .eq("user_id", user.id).gte("prayer_date", from).lte("prayer_date", today);
    if (!error) setRows(data || []);
  }, [supabase, user, from, today]);
  useEffect(() => { load(); }, [load]);

  const byKey = useMemo(() => Object.fromEntries(rows.map((r) => [`${r.prayer_date}:${r.prayer}`, r.status])), [rows]);

  const mark = async (prayer, status) => {
    const current = byKey[`${date}:${prayer}`];
    const prev = rows;
    if (current === status) {
      setRows(rows.filter((r) => !(r.prayer_date === date && r.prayer === prayer)));
      const { error } = await supabase.from("prayer_tracking").delete().match({ user_id: user.id, prayer_date: date, prayer });
      if (error) { setRows(prev); toast.error(t("error")); }
      return;
    }
    setRows([...rows.filter((r) => !(r.prayer_date === date && r.prayer === prayer)), { prayer_date: date, prayer, status }]);
    const { error } = await supabase.from("prayer_tracking")
      .upsert({ user_id: user.id, prayer_date: date, prayer, status }, { onConflict: "user_id,prayer_date,prayer" });
    if (error) { setRows(prev); toast.error(t("error")); return; }
    // Android app: reminders for a prayer already marked are taken off the phone.
    window.dispatchEvent(new Event("namaz-tracking-changed"));
  };

  if (!user) return <Notice tone="blue" action={<Link className="rounded-lg bg-primary px-3 py-1.5 text-sm text-white" to="/namaz/login">{t("login")}</Link>}>{t("loginToTrack")}</Notice>;

  const last7 = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const prayed = (d) => PRAYERS.filter((p) => { const s = byKey[`${d}:${p}`]; return s && s !== "missed"; }).length;
  let streak = 0;
  for (let i = prayed(today) === 5 ? 0 : 1; i < 30 && prayed(addDays(today, -i)) === 5; i++) streak++;
  const total7 = last7.reduce((s, d) => s + prayed(d), 0);

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <Card><p className="text-sm text-gray-500 dark:text-slate-400">{t("last7")}</p><p className="text-3xl font-bold text-primary">{localNumber(Math.round((total7 / 35) * 100), lang)}%</p></Card>
        <Card><p className="text-sm text-gray-500 dark:text-slate-400">{t("streak")}</p><p className="text-3xl font-bold text-primary">{localNumber(streak, lang)}</p></Card>
        <Card><p className="text-sm text-gray-500 dark:text-slate-400">{t("completion")} ({t("today")})</p><p className="text-3xl font-bold">{localNumber(prayed(today), lang)}/{localNumber(5, lang)}</p></Card>
      </div>
      <Card>
        <SectionTitle right={<input type="date" max={today} value={date} onChange={(e) => setDate(e.target.value || today)} className="rounded-lg border border-gray-300 px-2 py-1 text-sm dark:border-slate-600 dark:bg-slate-900" />}>
          {t("trackerTitle")} — {longDate(date, lang)}
        </SectionTitle>
        <ul className="divide-y divide-gray-100 dark:divide-slate-700">
          {PRAYERS.map((p) => (
            <li key={p} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <span className="w-20 font-semibold">{prayerLabel(p, lang)}</span>
              <div className="flex flex-wrap gap-2" role="group" aria-label={prayerLabel(p, lang)}>
                {STATUSES.map((s) => {
                  const on = byKey[`${date}:${p}`] === s.key;
                  return (
                    <button key={s.key} type="button" aria-pressed={on} onClick={() => mark(p, s.key)}
                      className={`rounded-full border px-3 py-1 text-xs transition ${on ? `${s.cls} border-transparent text-white` : "border-gray-300 hover:bg-gray-50 dark:border-slate-600 dark:hover:bg-slate-700"}`}>
                      {t(LABEL[s.key])}
                    </button>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>
      </Card>
      <Card>
        <SectionTitle right={<Link to="/namaz/report" className="text-sm text-primary hover:underline">{lang === "en" ? "Weekly · monthly · yearly report" : "সাপ্তাহিক · মাসিক · বার্ষিক রিপোর্ট"}</Link>}>{t("last7")}</SectionTitle>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-center text-sm">
            <thead><tr><th className="p-2 text-start">{t("date")}</th>{PRAYERS.map((p) => <th key={p} className="p-2">{prayerLabel(p, lang)}</th>)}</tr></thead>
            <tbody>
              {last7.map((d) => (
                <tr key={d} className="border-t border-gray-100 dark:border-slate-700">
                  <td className="p-2 text-start">{localNumber(Number(d.slice(8)), lang)}/{localNumber(Number(d.slice(5, 7)), lang)}</td>
                  {PRAYERS.map((p) => {
                    const s = STATUSES.find((x) => x.key === byKey[`${d}:${p}`]);
                    return <td key={p} className="p-2"><span title={s ? t(LABEL[s.key]) : "—"} className={`inline-block h-4 w-4 rounded-full ${s ? s.cls : "bg-gray-200 dark:bg-slate-700"}`} /></td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
};
export default Tracker;
