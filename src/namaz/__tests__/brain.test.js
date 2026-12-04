import { describe, expect, it } from "vitest";
import * as adhan from "adhan";
import {
  DEFAULT_BRAIN, activeState, endOfMonth, inQuietHours, learnProfile, modeSkipReason, normalizeBrain, periodSummary,
  personalTimesForDate, pickContent, planBrainJobsForUser, rankLabel, renderBrainMessage, stagePlan, streaks, userMosqueForDate,
  validatePersonalSchedule,
} from "../../../supabase/functions/_shared/brainCore.js";

const TZ = "Asia/Dhaka";
const at = (hhmm, date = "2026-12-04") => new Date(`${date}T${hhmm}:00+06:00`);
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

describe("brain settings", () => {
  it("fills defaults and clamps limits", () => {
    const b = normalizeBrain({ steps: { dhuhr: 99, fajr: 0 }, weak_boost: -3 });
    expect(b.steps.dhuhr).toBe(30);
    expect(b.steps.fajr).toBe(1);
    expect(b.steps.asr).toBe(DEFAULT_BRAIN.steps.asr);
    expect(b.weak_boost).toBe(0);
    expect(b.enabled).toBe(true);
  });
});

describe("stage plan (waqt start to jamaat)", () => {
  it("sends exactly the admin's count for Dhuhr 11:45 to 13:30, adhan at the adhan time", () => {
    const plan = stagePlan({ prayer: "dhuhr", waqt: at("11:45"), adhanAt: at("13:15"), jamaatAt: at("13:30"), total: 15 });
    expect(plan).toHaveLength(15);
    expect(plan[0].stage).toBe("start");
    expect(plan[0].at.getTime()).toBe(at("11:45").getTime());
    expect(plan.at(-1).stage).toBe("jamaat");
    expect(plan.at(-1).at.getTime()).toBe(at("13:30").getTime());
    const adh = plan.filter((s) => s.adhan);
    expect(adh).toHaveLength(1);
    expect(adh[0].at.getTime()).toBe(at("13:15").getTime());
    expect(plan.filter((s) => s.at < at("13:15")).every((s) => ["start", "prepare"].includes(s.stage))).toBe(true);
  });
  it("starts Maghrib 30 minutes early and calls the adhan at the waqt", () => {
    const plan = stagePlan({ prayer: "maghrib", waqt: at("17:15"), adhanAt: at("17:15"), jamaatAt: at("17:20"), total: 6, maghribLead: 30 });
    expect(plan[0].at.getTime()).toBe(at("16:45").getTime());
    expect(plan[0].stage).toBe("approach");
    expect(plan.find((s) => s.adhan).at.getTime()).toBe(at("17:15").getTime());
  });
  it("keeps the minimum gap between messages", () => {
    const plan = stagePlan({ prayer: "asr", waqt: at("15:00"), jamaatAt: at("15:20"), total: 30, minGap: 5 });
    expect(plan.length).toBeLessThanOrEqual(5);
  });
});

describe("personal mosque calendar", () => {
  const rows = [
    { prayer: "isha", jamaat_time: "20:00", start_date: "2026-12-01", end_date: null, created_at: "2026-11-30" },
    { prayer: "isha", jamaat_time: "20:30", start_date: "2026-12-04", end_date: endOfMonth("2026-12-04"), created_at: "2026-12-03" },
  ];
  it("'from 4 December to the end of the month, Isha at 20:30'", () => {
    expect(endOfMonth("2026-12-04")).toBe("2026-12-31");
    expect(personalTimesForDate(rows, "2026-12-03").isha).toBe("20:00");
    expect(personalTimesForDate(rows, "2026-12-04").isha).toBe("20:30");
    expect(personalTimesForDate(rows, "2026-12-31").isha).toBe("20:30");
    expect(personalTimesForDate(rows, "2027-01-01").isha).toBe("20:00");
  });
  it("puts the user's times over the admin mosque and names their own mosque", () => {
    const m = userMosqueForDate({ mosque: { id: "m1", name: "Admin", jamaat_times: { isha: "19:45", fajr: "05:30" } }, schedules: rows, ownName: "Baitul Aman" }, "2026-12-10");
    expect(m.name).toBe("Baitul Aman");
    expect(m.jamaat_times).toMatchObject({ isha: "20:30", fajr: "05:30" });
    expect(userMosqueForDate({ schedules: rows, ownName: "X" }, "2026-12-10").jamaat_times.isha).toBe("20:30");
  });
  it("validates rows", () => {
    expect(validatePersonalSchedule({ prayer: "isha", jamaat_time: "20:30", start_date: "2026-12-04" })).toBeNull();
    expect(validatePersonalSchedule({ prayer: "isha", jamaat_time: "8pm", start_date: "2026-12-04" })).toBeTruthy();
    expect(validatePersonalSchedule({ prayer: "isha", jamaat_time: "20:30", start_date: "2026-12-04", end_date: "2026-12-01" })).toBeTruthy();
  });
});

describe("learning and streaks", () => {
  const rows = [];
  for (let i = 1; i <= 10; i++) {
    const d = `2026-11-${String(20 + i).padStart(2, "0")}`.replace("2026-11-31", "2026-12-01");
    for (const p of ["fajr", "dhuhr", "asr", "maghrib", "isha"]) rows.push({ prayer_date: d, prayer: p, status: p === "fajr" && i % 2 ? "missed" : "on_time" });
  }
  it("marks a prayer the user often misses as weak", () => {
    const prof = learnProfile(rows, { today: "2026-12-04" });
    expect(prof.weak).toEqual(["fajr"]);
    expect(prof.prayers.dhuhr.rate).toBe(1);
  });
  it("counts consecutive full days", () => {
    const full = ["2026-12-01", "2026-12-02", "2026-12-03"].flatMap((d) => ["fajr", "dhuhr", "asr", "maghrib", "isha"].map((p) => ({ prayer_date: d, prayer: p, status: "jamaat" })));
    expect(streaks(full, "2026-12-04").current).toBe(3);
    expect(streaks(full, "2026-12-04").best).toBe(3);
  });
  it("summarises a period", () => {
    const s = periodSummary(rows, { from: "2026-11-27", to: "2026-12-01" });
    expect(s.expected).toBe(25);
    expect(rankLabel(3, 100, "en")).toBe("Top 3%");
  });
});

describe("quiet hours and modes", () => {
  const quiet = { quiet_enabled: true, quiet_start: "23:00", quiet_end: "04:30", quiet_level: "reduce" };
  it("detects quiet hours across midnight", () => {
    expect(inQuietHours(quiet, at("23:30"), TZ)).toBe(true);
    expect(inQuietHours(quiet, at("04:00"), TZ)).toBe(true);
    expect(inQuietHours(quiet, at("05:00"), TZ)).toBe(false);
  });
  it("keeps only the adhan in reduce-quiet, nothing in mute", () => {
    expect(modeSkipReason({ kind: "brain_step", stage: "adhan" }, quiet, at("04:10"), TZ)).toBeNull();
    expect(modeSkipReason({ kind: "brain_step", stage: "prepare" }, quiet, at("04:10"), TZ)).toBeTruthy();
    expect(modeSkipReason({ kind: "brain_step", stage: "adhan" }, { ...quiet, quiet_level: "mute" }, at("04:10"), TZ)).toBeTruthy();
  });
  it("sick mode never sends missed alerts; an expired mode is normal", () => {
    expect(modeSkipReason({ kind: "brain_missed" }, { mode: "sick" }, at("12:00"), TZ)).toBeTruthy();
    expect(modeSkipReason({ kind: "brain_step", stage: "prepare" }, { mode: "sleep", mode_level: "reduce" }, at("12:00"), TZ)).toBeTruthy();
    expect(modeSkipReason({ kind: "brain_step", stage: "adhan" }, { mode: "sleep", mode_level: "reduce" }, at("12:00"), TZ)).toBeNull();
    expect(activeState({ mode: "sick", mode_until: "2026-12-01T00:00:00Z" }, at("12:00")).mode).toBe("normal");
  });
});

describe("messages", () => {
  const lib = [
    { id: "a", stage: "prepare", body_bn: "অজু করুন", source: "" },
    { id: "b", stage: "prepare", body_bn: "প্রস্তুতি", source: "" },
    { id: "c", stage: "adhan", body_bn: "আজানের দোয়া", source: "আবু দাউদ ৫২১" },
  ];
  it("varies texts without repeating inside a stream", () => {
    const used = new Set();
    const x = pickContent(lib, { userId: "u", date: "d", prayer: "dhuhr", stage: "prepare", step: 1, used });
    const y = pickContent(lib, { userId: "u", date: "d", prayer: "dhuhr", stage: "prepare", step: 2, used });
    expect(x.id).not.toBe(y.id);
  });
  it("renders calm Bangla text with the source and no emoji", () => {
    const m = renderBrainMessage({ kind: "brain_step", stage: "adhan", prayer: "dhuhr", at: at("13:15").toISOString(), jamaat_at: at("13:30").toISOString(), timezone: TZ }, lib[2]);
    expect(m.title).toContain("যোহর");
    expect(m.body).toContain("আবু দাউদ ৫২১");
    expect(EMOJI.test(m.title + m.body)).toBe(false);
    const travel = renderBrainMessage({ kind: "brain_ask", prayer: "asr", travel: true, at: at("16:00").toISOString(), timezone: TZ });
    expect(travel.body).toContain("কসর");
  });
});

describe("planning jobs", () => {
  const loc = { latitude: 23.8103, longitude: 90.4125, timezone: TZ, city: "Dhaka" };
  const user = { id: "u1" };
  it("plans steps, the question, the last call and the missed alert with stable keys", () => {
    const rows = planBrainJobsForUser(adhan, { user, prefs: {}, brain: {}, channels: ["in_app", "push", "email"], location: loc, now: at("10:00"), lookaheadHours: 12,
      mosque: { id: "m", name: "M", jamaat_times: { dhuhr: "13:30", asr: "16:15", maghrib: "+5", isha: "19:30" } } });
    const dhuhr = rows.filter((r) => r.payload.prayer === "dhuhr" && r.payload.date === "2026-12-04");
    expect(dhuhr.filter((r) => r.kind === "brain_step")).toHaveLength(15);
    expect(dhuhr.every((r) => r.payload.prayer_label_key === "jumuah")).toBe(true); // 4 Dec 2026 is a Friday
    expect(dhuhr.some((r) => r.kind === "brain_ask")).toBe(true);
    expect(dhuhr.filter((r) => r.kind === "brain_missed").map((r) => r.channel).sort()).toEqual(["email", "push"]);
    expect(new Set(rows.map((r) => r.idempotency_key)).size).toBe(rows.length);
    const again = planBrainJobsForUser(adhan, { user, prefs: {}, brain: {}, channels: ["in_app", "push", "email"], location: loc, now: at("10:00"), lookaheadHours: 12,
      mosque: { id: "m", name: "M", jamaat_times: { dhuhr: "13:30", asr: "16:15", maghrib: "+5", isha: "19:30" } } });
    expect(again.map((r) => r.idempotency_key)).toEqual(rows.map((r) => r.idempotency_key));
    expect(rows.some((r) => r.kind === "brain_report" && r.payload.period === "week")).toBe(true);
  });
  it("gives weak prayers extra help and skips the question an admin schedule already asks", () => {
    const rows = planBrainJobsForUser(adhan, { user, brain: { steps: { asr: 5 } }, channels: ["in_app"], location: loc, now: at("10:00"), lookaheadHours: 12,
      profile: { weak: ["asr"] }, attendancePrayers: ["asr"], mosque: { id: "m", name: "M", jamaat_times: { asr: "16:15" } } });
    const asr = rows.filter((r) => r.payload.prayer === "asr" && r.payload.date === "2026-12-04");
    expect(asr.filter((r) => r.kind === "brain_step").length).toBe(9);
    expect(asr.every((r) => r.channel === "in_app")).toBe(true);
    expect(asr.some((r) => r.kind === "brain_ask")).toBe(false);
  });
  it("plans nothing without a live channel or when the brain is off", () => {
    expect(planBrainJobsForUser(adhan, { user, channels: ["email"], location: loc, now: at("10:00") })).toEqual([]);
    expect(planBrainJobsForUser(adhan, { user, brain: { enabled: false }, channels: ["push"], location: loc, now: at("10:00") })).toEqual([]);
  });
});

describe("personal schedules: overlap and admin brain test", () => {
  it("the range that starts later wins, then the newer one", () => {
    const rows = [
      { prayer: "isha", jamaat_time: "20:00", start_date: "2026-12-01", end_date: null, created_at: "2026-12-01T00:00:00Z" },
      { prayer: "isha", jamaat_time: "20:30", start_date: "2026-12-04", end_date: "2026-12-31", created_at: "2026-11-01T00:00:00Z" },
      { prayer: "isha", jamaat_time: "20:45", start_date: "2026-12-04", end_date: "2026-12-31", created_at: "2026-12-02T00:00:00Z" },
    ];
    expect(personalTimesForDate(rows, "2026-12-03").isha).toBe("20:00");
    expect(personalTimesForDate(rows, "2026-12-10").isha).toBe("20:45");
    expect(personalTimesForDate(rows, "2027-01-01").isha).toBe("20:00");
  });
  it("an admin's sample brain message is not stopped by the admin's own marks or modes", async () => {
    const { skipReason } = await import("../../../supabase/functions/_shared/notifyCore.js");
    const job = { kind: "brain_step", channel: "push", scheduled_at: new Date().toISOString(), payload: { test: true, prayer: "dhuhr" } };
    const ctx = { prefs: { push_enabled: true }, global: {}, profile: { is_active: true }, prayed: true, attended: true, brainReason: "sleep mode" };
    expect(skipReason(job, ctx)).toBeNull();
    expect(skipReason({ ...job, payload: { prayer: "dhuhr" } }, ctx)).not.toBeNull();
  });
});
