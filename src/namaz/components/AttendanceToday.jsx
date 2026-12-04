/* eslint-disable react/prop-types */
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import { useNamaz } from "../context/NamazContext";
import { Card, SectionTitle } from "./ui";
import { prayerLabel } from "../lib/format";
import { ATT_BADGE, ATT_PRAYERS, ATT_RESPONSES, ATT_STYLE, attLabel, sendAttendance, thanksText } from "../lib/attendance";

/** Dashboard card: today's হাজিরা for each prayer whose waqt has begun, with the three answers. */
const AttendanceToday = ({ times, today, now }) => {
  const { lang, user, supabase } = useNamaz();
  const L = (bn, en) => (lang === "en" ? en : bn);
  const [rows, setRows] = useState({});
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    if (!supabase || !user) return;
    const { data } = await supabase.from("attendance_responses").select("prayer,response").eq("user_id", user.id).eq("prayer_date", today);
    setRows(Object.fromEntries((data || []).map((r) => [r.prayer === "jumuah" ? "dhuhr" : r.prayer, r.response])));
  }, [supabase, user, today]);
  useEffect(() => { load(); }, [load]);

  if (!user) return null;
  const started = ATT_PRAYERS.filter((p) => times?.[p] && times[p] <= now);
  const answer = async (prayer, response) => {
    setBusy(prayer);
    try {
      await sendAttendance(supabase, { date: today, prayer, response });
      toast.success(thanksText(response, lang), { duration: 6000 });
      await load();
    } catch (e) { toast.error(e?.message || L("সংরক্ষণ করা যায়নি", "Could not save")); }
    setBusy(null);
  };
  const done = started.filter((p) => rows[p]).length;

  return (
    <Card>
      <SectionTitle right={<Link to="/namaz/tracker" className="text-sm text-primary hover:underline">{L("ট্র্যাকার", "Tracker")}</Link>}>
        {L("আজকের হাজিরা", "Today's attendance")} <span className="text-sm font-normal text-gray-500">({new Intl.NumberFormat(lang === "en" ? "en" : "bn-BD").format(done)}/{new Intl.NumberFormat(lang === "en" ? "en" : "bn-BD").format(started.length)})</span>
      </SectionTitle>
      {started.length === 0 ? <p className="text-sm text-gray-500">{L("আজকের প্রথম ওয়াক্ত এখনো শুরু হয়নি।", "No waqt has started yet today.")}</p> : (
        <ul className="divide-y divide-gray-100 dark:divide-slate-700">
          {started.map((p) => (
            <li key={p} className="flex flex-wrap items-center gap-2 py-2">
              <span className="w-16 font-semibold">{prayerLabel(p, lang)}</span>
              {rows[p] && <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${ATT_BADGE[rows[p]]}`}>{attLabel(rows[p], lang)}</span>}
              <span className="ms-auto flex flex-wrap gap-1">
                {ATT_RESPONSES.filter((r) => r !== rows[p]).map((r) => (
                  <button key={r} type="button" disabled={busy === p} onClick={() => answer(p, r)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-medium disabled:opacity-50 ${rows[p] ? "border border-gray-300 text-gray-600 dark:border-slate-600 dark:text-slate-300" : ATT_STYLE[r]}`}>
                    {attLabel(r, lang)}
                  </button>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
};
export default AttendanceToday;
