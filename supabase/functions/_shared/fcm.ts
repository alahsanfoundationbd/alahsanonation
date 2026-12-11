// Firebase Cloud Messaging (HTTP v1) for the native Android app.
// Needs the Edge Function secret FCM_SERVICE_ACCOUNT_JSON (the Firebase service account
// JSON, server-only). Without it, FCM is skipped; local reminders on the phone still work.
import { fcmTokenGone } from "./nativeCore.js";

type ServiceAccount = { client_email: string; private_key: string; project_id: string; token_uri?: string };
let account: ServiceAccount | null | undefined;
let cached: { token: string; exp: number } | null = null;

function serviceAccount(): ServiceAccount | null {
  if (account !== undefined) return account;
  try {
    const raw = Deno.env.get("FCM_SERVICE_ACCOUNT_JSON") || "";
    const sa = raw ? JSON.parse(raw) : null;
    account = sa?.client_email && sa?.private_key && sa?.project_id ? sa : null;
  } catch { account = null; }
  return account ?? null;
}

export const fcmConfigured = () => Boolean(serviceAccount());

const b64url = (data: Uint8Array | string) => {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  let s = ""; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

async function accessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.exp - 120 > now) return cached.token;
  const tokenUri = sa.token_uri || "https://oauth2.googleapis.com/token";
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: tokenUri, iat: now, exp: now + 3600 }));
  const pem = sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${header}.${claims}`)));
  const res = await fetch(tokenUri, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${header}.${claims}.${b64url(sig)}` }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) throw new Error(`FCM auth failed: ${res.status} ${j.error || ""}`);
  cached = { token: j.access_token, exp: now + Number(j.expires_in || 3600) };
  return cached.token;
}

/** Sends one FCM v1 message. Never throws. */
export async function sendFcm(message: Record<string, unknown>): Promise<{ ok: boolean; status: number; id?: string; error?: string; gone?: boolean }> {
  const sa = serviceAccount();
  if (!sa) return { ok: false, status: 0, error: "FCM is not configured (FCM_SERVICE_ACCOUNT_JSON missing)" };
  try {
    const token = await accessToken(sa);
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(message),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, status: res.status, id: body?.name };
    return { ok: false, status: res.status, error: String(body?.error?.message || res.statusText).slice(0, 500), gone: fcmTokenGone(res.status, body) };
  } catch (e) {
    return { ok: false, status: 0, error: String((e as Error)?.message || e).slice(0, 500) };
  }
}
