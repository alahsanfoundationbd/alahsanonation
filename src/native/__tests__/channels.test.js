import { describe, it, expect } from "vitest";
import { localIdFor, planLocal, diffPending, toLocalNotification, MIN_LEAD_MS, MAX_LOCAL, CHANNEL_IDS } from "../channels.js";
import { ANDROID_CHANNELS } from "../../../supabase/functions/_shared/nativeCore.js";
import { toAppPath } from "../platform.js";

const NOW = Date.parse("2026-12-11T10:00:00Z");
const at = (min) => new Date(NOW + min * 60000).toISOString();
const item = (id, min, extra = {}) => ({ job_id: id, at: at(min), title: `t${id}`, body: "b", channel: "namaz_reminder", ...extra });

describe("localIdFor", () => {
  it("is stable, positive and fits a Java int", () => {
    const a = localIdFor("job:abc");
    expect(a).toBe(localIdFor("job:abc"));
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThanOrEqual(0x7fffffff);
    expect(localIdFor("job:abd")).not.toBe(a);
  });
  it("has no collisions across a month of reminder ids", () => {
    const ids = new Set();
    for (let i = 0; i < 5000; i++) ids.add(localIdFor(`job:00000000-0000-0000-0000-${String(i).padStart(12, "0")}`));
    expect(ids.size).toBe(5000);
  });
});

describe("planLocal", () => {
  it("keeps future server items once, sorted, and skips ones too close to now", () => {
    const out = planLocal({ items: [item("b", 30), item("a", 10), item("a", 10), item("c", 0.5)], now: NOW });
    expect(out.map((n) => n.extra.job_id)).toEqual(["a", "b"]);
    expect(out[0].schedule.at.getTime() - NOW).toBeGreaterThan(MIN_LEAD_MS);
    expect(out[0].schedule.allowWhileIdle).toBe(true);
  });

  it("adds the offline adhan only after the server's horizon and only when allowed", () => {
    const fallback = [
      { date: "2026-12-11", prayer: "asr", at: at(60), title: "আসর", body: "আজান" },
      { date: "2026-12-11", prayer: "maghrib", at: at(400), title: "মাগরিব", body: "আজান" },
    ];
    const until = at(330);
    expect(planLocal({ fallback, until, allowFallback: false, now: NOW })).toHaveLength(0);
    const out = planLocal({ fallback, until, allowFallback: true, now: NOW });
    expect(out.map((n) => n.extra.prayer)).toEqual(["maghrib"]);
    expect(out[0].channelId).toBe("namaz_adhan");
  });

  it("never schedules more than the cap", () => {
    const items = Array.from({ length: 300 }, (_, i) => item(`j${i}`, 5 + i));
    expect(planLocal({ items, now: NOW })).toHaveLength(MAX_LOCAL);
  });
});

describe("diffPending", () => {
  it("keeps unchanged ones, re-adds changed ones and cancels stale ones", () => {
    const a = toLocalNotification(item("a", 10));
    const b = toLocalNotification(item("b", 20));
    const bChanged = { ...b, title: "new" };
    const stale = toLocalNotification(item("old", 15));
    const foreign = { id: 7, title: "x", body: "y", schedule: { at: new Date(at(5)) }, extra: { source: "other" } };
    const { cancel, add } = diffPending([a, b, stale, foreign], [a, bChanged]);
    expect(cancel.map((c) => c.id).sort()).toEqual([b.id, stale.id].sort());
    expect(add).toEqual([bChanged]);
  });
});

describe("channels", () => {
  it("server and phone use the same Android channel ids", () => {
    expect(CHANNEL_IDS.sort()).toEqual(Object.values(ANDROID_CHANNELS).sort());
  });
});

describe("toAppPath", () => {
  it("maps portal links into the app and leaves other sites alone", () => {
    expect(toAppPath("/namaz/tracker")).toBe("/namaz/tracker");
    expect(toAppPath("https://alahsanonation-nu.vercel.app/namaz/inbox?x=1", "https://alahsanonation-nu.vercel.app", "localhost")).toBe("/namaz/inbox?x=1");
    expect(toAppPath("https://evil.example/namaz", "https://alahsanonation-nu.vercel.app", "localhost")).toBeNull();
    expect(toAppPath("//evil.example/x")).toBeNull();
  });
});
