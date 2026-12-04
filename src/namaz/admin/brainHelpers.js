// Shared by the brain page, the prayer pages and the live monitor.
import { useCallback, useEffect, useState } from "react";
import { useNamaz } from "../context/NamazContext";
import { DEFAULT_BRAIN, normalizeBrain, stagePlan } from "../lib/brain";

export const STAGE_BN = {
  approach: "সময় হয়ে আসছে", start: "ওয়াক্ত শুরু", prepare: "প্রস্তুতি", adhan: "আজান", remind: "স্মরণ", urgent: "শেষ সতর্কতা", jamaat: "জামাত",
  ask: "হাজিরার প্রশ্ন", missed: "ছুটে যাওয়া", prayed: "আদায়ের পর", streak: "ধারাবাহিকতা", travel: "সফর", any: "যেকোনো ধাপ",
};
export const KIND_BN = { ayah: "আয়াত", hadith: "হাদিস", nasihat: "নসিহত" };

/** Load and save the brain settings (platform_settings.brain). */
export function useBrainSettings() {
  const { supabase } = useNamaz();
  const [brain, setBrain] = useState(null);
  const load = useCallback(async () => {
    const { data } = await supabase.from("platform_settings").select("value").eq("key", "brain").maybeSingle();
    setBrain(normalizeBrain(data?.value || DEFAULT_BRAIN));
  }, [supabase]);
  useEffect(() => { if (supabase) load(); }, [supabase, load]);
  const save = async (next) => {
    const value = normalizeBrain(next);
    const { error } = await supabase.from("platform_settings").upsert({ key: "brain", value, is_public: false }, { onConflict: "key" });
    if (error) throw error;
    setBrain(value);
    return value;
  };
  return { brain, setBrain, save, reload: load };
}

/** Today's planned times for one prayer under the current settings (preview). */
export function previewSteps(brain, prayer, plan) {
  const waqt = plan.times?.[prayer];
  if (!(waqt instanceof Date)) return [];
  const order = ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"];
  const next = plan.times?.[order[order.indexOf(prayer) + 1]] || null;
  return stagePlan({
    prayer, waqt, adhanAt: plan.adhan?.[prayer] || null, jamaatAt: plan.jamaat?.[prayer] || null, end: next,
    total: brain.steps[prayer], maghribLead: brain.maghrib_lead_minutes, minGap: brain.min_gap_minutes,
  });
}

