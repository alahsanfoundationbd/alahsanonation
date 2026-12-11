import { describe, it, expect } from "vitest";
import { isLocalKind, coveredLocally, androidChannel, localItem, fcmMessage, fcmTokenGone, appPath, nativeBody } from "./nativeCore.js";

const job = (o = {}) => ({ id: "11111111-1111-1111-1111-111111111111", channel: "push", kind: "prayer_start", scheduled_at: "2026-12-11T10:00:00Z", payload: { prayer: "asr", date: "2026-12-11" }, ...o });

describe("isLocalKind", () => {
  it("allows planned prayer/jamaat reminders and keeps event messages on the server", () => {
    expect(isLocalKind(job())).toBe(true);
    expect(isLocalKind(job({ kind: "jamaat_step" }))).toBe(true);
    expect(isLocalKind(job({ kind: "announcement" }))).toBe(false);
    expect(isLocalKind(job({ kind: "test" }))).toBe(false);
    expect(isLocalKind(job({ channel: "email" }))).toBe(false);
    expect(isLocalKind(job({ payload: { test: true } }))).toBe(false);
  });
});

describe("coveredLocally", () => {
  const device = { id: "d1", can_notify: true };
  it("is true only for a job this phone confirmed", () => {
    const cov = new Set([`d1|${job().id}`]);
    expect(coveredLocally(job(), device, cov)).toBe(true);
    expect(coveredLocally(job(), { id: "d2", can_notify: true }, cov)).toBe(false);
    expect(coveredLocally(job(), { ...device, can_notify: false }, cov)).toBe(false);
    expect(coveredLocally(job({ kind: "announcement" }), device, new Set([`d1|${job().id}`]))).toBe(false);
  });
});

describe("rendering", () => {
  it("chooses the adhan channel for adhan payloads", () => {
    expect(androidChannel(job(), { adhan: true })).toBe("namaz_adhan");
    expect(androidChannel(job({ kind: "announcement" }), {})).toBe("namaz_announcement");
    expect(androidChannel(job({ kind: "jamaat_step" }), {})).toBe("namaz_reminder");
  });
  it("adds the step marker and keeps links inside the app", () => {
    expect(nativeBody({ body: "  জামাত   ১০ মিনিট পর ", step: "২/৪" })).toBe("জামাত ১০ মিনিট পর (২/৪)");
    expect(appPath("https://site.test/namaz/inbox", "https://site.test")).toBe("/namaz/inbox");
    expect(appPath("javascript:alert(1)")).toBe("/namaz");
    const it1 = localItem(job(), { title: "আসর", body: "সময় হয়েছে", adhan: true, url: "/namaz?adhan=asr" });
    expect(it1).toMatchObject({ job_id: job().id, channel: "namaz_adhan", adhan: true, url: "/namaz?adhan=asr", group: "2026-12-11:asr" });
  });
  it("builds an FCM message with string data and the adhan sound", () => {
    const m = fcmMessage("tok", job(), { title: "আসর", body: "b", adhan: true });
    expect(m.message.token).toBe("tok");
    expect(Object.values(m.message.data).every((v) => typeof v === "string")).toBe(true);
    expect(m.message.android.notification).toMatchObject({ channel_id: "namaz_adhan", sound: "adhan", tag: job().id });
  });
  it("recognises dead tokens", () => {
    expect(fcmTokenGone(404, {})).toBe(true);
    expect(fcmTokenGone(400, { error: { details: [{ errorCode: "UNREGISTERED" }] } })).toBe(true);
    expect(fcmTokenGone(500, {})).toBe(false);
  });
});
