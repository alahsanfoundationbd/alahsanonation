// The signed-in user's jamaat setup for one date: their preferences, the mosque
// in force (their own, else the admin's default) with that date's calendar
// changes applied, the user's own jamaat times for that date on top
// ("৪ ডিসেম্বর থেকে মাসের শেষ পর্যন্ত এশা ৮:৩০"), and the answers they already gave.
import { useCallback, useEffect, useState } from "react";
import { useNamaz } from "../context/NamazContext";
import { effectiveJamaatPrefs, pickMosque } from "../lib/jamaat";
import { userMosqueForDate } from "../lib/brain";

export const JAMAAT_CHANGED = "namaz-jamaat-changed";
export const announceJamaatChange = () => window.dispatchEvent(new Event(JAMAAT_CHANGED));

export function useJamaat(date) {
  const { user, supabase, platform } = useNamaz();
  const policy = platform?.jamaat_reminders;
  const [state, setState] = useState({ loaded: false, jp: null, mosque: null, answers: {} });

  const load = useCallback(async () => {
    if (!supabase || !user) { setState({ loaded: true, jp: null, mosque: null, answers: {} }); return; }
    const [p, m, c, r, own] = await Promise.all([
      supabase.from("jamaat_preferences").select("*").eq("user_id", user.id).maybeSingle(),
      supabase.from("mosques").select("id,name,area,jamaat_times,is_default").eq("is_active", true),
      supabase.from("mosque_jamaat_calendar").select("mosque_id,jamaat_date,jamaat_times,note").eq("jamaat_date", date),
      supabase.from("jamaat_responses").select("prayer,response").eq("user_id", user.id).eq("prayer_date", date),
      supabase.from("user_jamaat_schedules").select("prayer,jamaat_time,start_date,end_date,is_active,created_at")
        .eq("user_id", user.id).lte("start_date", date).or(`end_date.is.null,end_date.gte.${date}`),
    ]);
    // The admin's rule (from the waqt, every N minutes) wins over old per-user values.
    const jp = effectiveJamaatPrefs(p.data || null, policy);
    const base = jp ? pickMosque(jp, m.data || []) : (m.data || []).find((x) => x.is_default) || null;
    setState({
      loaded: true, jp,
      mosque: userMosqueForDate({ mosque: base, calendar: c.data || [], schedules: own.data || [], ownName: p.data?.own_mosque_name || "" }, date),
      answers: Object.fromEntries((r.data || []).map((x) => [x.prayer, x.response])),
    });
  }, [supabase, user, date, policy]);
  useEffect(() => { load(); }, [load]);
  // Other parts of the portal announce changes (an answer, reminders turned on/off).
  useEffect(() => {
    const h = () => load();
    window.addEventListener(JAMAAT_CHANGED, h);
    return () => window.removeEventListener(JAMAAT_CHANGED, h);
  }, [load]);

  const setAnswer = (prayer, response) => setState((s) => ({ ...s, answers: { ...s.answers, [prayer]: response } }));
  return { ...state, reload: load, setAnswer };
}

/** Record an answer ("preparing" / "going" / "prayed" / "later") for today's prayer. */
export async function sendJamaatAnswer(supabase, { date, prayer, response }) {
  const { error } = await supabase.functions.invoke("jamaat-respond", { body: { date, prayer, response } });
  if (error) throw error;
  announceJamaatChange();
}
