import { describe, expect, it } from "vitest";
import { INBOX_VIA, inboxActions, inboxKey, inboxMeta } from "../../../supabase/functions/_shared/notifyCore.js";
import { actionTarget, groupByDay, hasPrayedAction, trackerPrayer, upsertItem } from "../lib/inbox";

const U = "11111111-1111-1111-1111-111111111111";

describe("bell inbox: one message per reminder", () => {
  it("push, Gmail and in-app copies of a reminder share one inbox key", () => {
    const keys = ["push", "email", "in_app"].map((channel) => inboxKey({ user_id: U, channel, idempotency_key: `${U}:${channel}:jamaat:2026-12-04:dhuhr:15`, payload: {} }));
    expect(new Set(keys).size).toBe(1);
    expect(keys[0]).toBe(`${U}:jamaat:2026-12-04:dhuhr:15`);
  });
  it("rule messages use their dedupe key", () => {
    expect(inboxKey({ user_id: U, channel: "push", idempotency_key: "x", payload: { dedupe: "rule:1:2026-12-04:720" } })).toBe(`${U}:rule:1:2026-12-04:720`);
  });
  it("no user → no key", () => { expect(inboxKey({ channel: "push" })).toBeNull(); });
  it("channel names shown in the inbox", () => { expect(INBOX_VIA).toEqual({ push: "push", email: "gmail", in_app: "in_app" }); });
  it("meta keeps only prayer facts", () => {
    expect(inboxMeta({ kind: "rule_reminder", payload: { prayer: "dhuhr", date: "2026-12-04", adhan: true, rule_snapshot: { secret: 1 } } }))
      .toEqual({ kind: "rule_reminder", prayer: "dhuhr", date: "2026-12-04", adhan: true });
  });
});

describe("bell inbox: buttons are safe links", () => {
  it("makes site links relative and drops unsafe ones", () => {
    const out = inboxActions([
      { label: "পড়েছি", url: "https://site.example/namaz/action?t=1", kind: "prayed" },
      { label: "js", url: "javascript:alert(1)" },
      { label: "proto", url: "//evil.example" },
      { label: "http", url: "http://plain.example" },
      { label: "Ext", url: "https://quran.com" },
      { label: "", url: "/namaz" },
    ], "https://site.example/");
    expect(out).toEqual([{ label: "পড়েছি", url: "/namaz/action?t=1", kind: "prayed" }, { label: "Ext", url: "https://quran.com" }]);
  });
  it("at most three buttons", () => {
    expect(inboxActions(Array.from({ length: 6 }, (_, i) => ({ label: `b${i}`, url: "/namaz" })))).toHaveLength(3);
  });
  it("client accepts only portal or https targets", () => {
    expect(actionTarget("/namaz/tracker")).toEqual({ internal: true, href: "/namaz/tracker" });
    expect(actionTarget("https://x.example")).toEqual({ internal: false, href: "https://x.example" });
    expect(actionTarget("javascript:alert(1)")).toBeNull();
    expect(actionTarget("//evil")).toBeNull();
  });
});

describe("bell inbox: chat list", () => {
  it("groups oldest-first by day in the user's time zone", () => {
    const g = groupByDay([
      { id: "b", created_at: "2026-12-04T10:00:00Z" },
      { id: "a", created_at: "2026-12-03T19:00:00Z" }, // 01:00 on 4 Dec in Dhaka
      { id: "c", created_at: "2026-12-03T10:00:00Z" },
    ], "Asia/Dhaka");
    expect(g.map((x) => [x.day, x.items.map((i) => i.id)])).toEqual([["2026-12-03", ["c"]], ["2026-12-04", ["a", "b"]]]);
  });
  it("realtime insert appends, update replaces", () => {
    let list = [{ id: "1", created_at: "2026-12-04T10:00:00Z", via: ["push"] }];
    list = upsertItem(list, { id: "2", created_at: "2026-12-04T10:05:00Z" });
    list = upsertItem(list, { id: "1", created_at: "2026-12-04T10:00:00Z", via: ["gmail", "push"] });
    expect(list.map((i) => i.id)).toEqual(["1", "2"]);
    expect(list[0].via).toEqual(["gmail", "push"]);
  });
  it("attendance slot and own prayed button", () => {
    expect(trackerPrayer("jumuah")).toBe("dhuhr");
    expect(trackerPrayer("iftar")).toBeNull();
    expect(hasPrayedAction({ actions: [{ kind: "prayed" }] })).toBe(true);
    expect(hasPrayedAction({ actions: [] })).toBe(false);
  });
});

describe("inbox categories and search", () => {
  it("files each kind under one tab", async () => {
    const { inboxCategory } = await import("../lib/inbox");
    expect(inboxCategory("brain_step")).toBe("prayer");
    expect(inboxCategory("brain_missed")).toBe("prayer");
    expect(inboxCategory("brain_ask")).toBe("attendance");
    expect(inboxCategory("attendance_reply")).toBe("attendance");
    expect(inboxCategory("brain_report")).toBe("report");
    expect(inboxCategory("guardian")).toBe("report");
    expect(inboxCategory("announcement")).toBe("admin");
  });
  it("searches title and body, ignoring case", async () => {
    const { searchItems } = await import("../lib/inbox");
    const items = [{ title: "যোহরের ওয়াক্ত", body: "প্রস্তুতি নিন" }, { title: "Weekly report", body: "You prayed 30" }];
    expect(searchItems(items, "প্রস্তুতি")).toHaveLength(1);
    expect(searchItems(items, "WEEKLY")).toHaveLength(1);
    expect(searchItems(items, "  ")).toHaveLength(2);
  });
});
