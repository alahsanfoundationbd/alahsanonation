/* eslint-disable react/prop-types */
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import { useNamaz } from "../context/NamazContext";
import { Button, Card, SectionTitle } from "./ui";
import { clock, prayerLabel } from "../lib/format";
import { MAX_WAQT_WINDOW_MINUTES, jamaatTimesForDay } from "../lib/jamaat";
import { sendJamaatAnswer } from "../hooks/useJamaat";

const RESPONSE_LABEL = {
  going: ["যাচ্ছি", "Going"], later: ["পরে পড়ব", "Later"], prayed: ["পড়েছি", "Prayed"],
  preparing: ["প্রস্তুত হচ্ছি", "Getting ready"],
};

/** Today's jamaat times with one-tap answers (shown when jamaat reminders are on). */
const JamaatToday = ({ times, today, now, jamaat }) => {
  const { lang, user, supabase, timeZone } = useNamaz();
  const L = (bn, en) => (lang === "en" ? en : bn);
  const { jp, mosque, answers, setAnswer } = jamaat;
  const [busy, setBusy] = useState("");

  const jt = useMemo(() => {
    if (!jp?.enabled) return {};
    const [y, m, d] = today.split("-").map(Number);
    const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return jamaatTimesForDay({ times, date: today, timeZone, weekday, custom: jp.custom_times || {}, mosque });
  }, [jp, mosque, times, today, timeZone]);

  if (!user || !jp?.enabled || Object.keys(jt).length === 0) return null;

  const answer = async (prayer, response) => {
    setBusy(`${prayer}:${response}`);
    try { await sendJamaatAnswer(supabase, { date: today, prayer, response }); } catch (error) {
      setBusy("");
      return toast.error(error.message || L("সমস্যা হয়েছে", "Something went wrong"));
    }
    setBusy("");
    toast.success(response === "going" ? L("জাযাকাল্লাহু খাইরান! ট্র্যাকারে লেখা হয়েছে", "JazakAllahu khairan! Saved to your tracker")
      : response === "prayed" ? L("আলহামদুলিল্লাহ! ট্র্যাকারে লেখা হয়েছে", "Alhamdulillah! Saved to your tracker")
      : response === "preparing" ? L("মাশাআল্লাহ! জামাত শুরুর সময় একবার জানানো হবে", "MashaAllah! We'll call once when the jamaat starts")
      : L("ঠিক আছে, আজকের রিমাইন্ডার বন্ধ করা হলো", "OK, reminders for this prayer stopped"));
    setAnswer(prayer, response);
  };

  return (
    <Card>
      <SectionTitle right={<Link to="/namaz/notifications" className="text-sm text-primary hover:underline">{L("জামাত সেটিংস", "Jamaat settings")}</Link>}>
        {L("আজকের জামাত", "Today's jamaat")}{mosque ? ` · ${mosque.name}` : ""}
      </SectionTitle>
      <ul className="divide-y divide-gray-100 dark:divide-slate-700">
        {Object.entries(jt).map(([p, at]) => {
          const mins = (at.getTime() - now.getTime()) / 60000;
          // From the first reminder (the waqt, or N minutes before) until 4h after the jamaat.
          const lead = jp.start_from_waqt ? Math.min(Number(jp.max_window_minutes) || MAX_WAQT_WINDOW_MINUTES, (at - times[p]) / 60000) : (jp.lead_minutes || 30);
          const open = mins <= Math.max(lead, 0) && mins > -240;
          // "Getting ready" shows until the jamaat; after it, ask whether they prayed.
          const done = answers[p] === "preparing" && mins <= 0 ? null : answers[p];
          const choices = mins > 0 ? ["preparing", "later"] : ["prayed", "later"];
          return (
            <li key={p} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span><strong>{prayerLabel(p, lang)}</strong> <span className="ms-1 text-gray-600 dark:text-slate-300">{clock(at, timeZone, lang)}</span></span>
              {done ? (
                <span className="rounded-full bg-blue-100 px-3 py-1 text-xs text-blue-800 dark:bg-blue-900/40 dark:text-blue-200">{RESPONSE_LABEL[done][lang === "en" ? 1 : 0]}</span>
              ) : open || answers[p] === "preparing" ? (
                <span className="flex flex-wrap gap-2">
                  {choices.map((r) => (
                    <Button key={r} variant={r === "later" ? "outline" : "primary"} className="!min-h-[34px] !px-3 !py-1" disabled={Boolean(busy)} onClick={() => answer(p, r)}>
                      {RESPONSE_LABEL[r][lang === "en" ? 1 : 0]}
                    </Button>
                  ))}
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Card>
  );
};
export default JamaatToday;
