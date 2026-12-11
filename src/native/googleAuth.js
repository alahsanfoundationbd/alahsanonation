// Google sign-in inside the Android app.
// 1) Native: Android Credential Manager returns a Google ID token, Supabase signs in with it.
// 2) Fallback (Android OAuth client not set up yet, or no Google Play services): the normal
//    Supabase Google page opens in the browser, comes back to the portal's /namaz/app-auth,
//    and that page hands only the one-time code to the app (bd.org.alahsan.namaz://auth?code=…).
//    The app's client uses the PKCE flow, so the code is useless without the secret verifier
//    kept inside the app: another app catching the link cannot sign in with it.
import { Browser } from "@capacitor/browser";
import { AlAhsanNative } from "./bridge";
import { PUBLIC_SITE_URL } from "./platform";

export const GOOGLE_WEB_CLIENT_ID = import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID || "805588816657-k7siuqp3fe2m2t1qm2ulnb89mqnl7g7c.apps.googleusercontent.com";
export const APP_SCHEME = "bd.org.alahsan.namaz";

const randomNonce = () => {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
};
async function sha256Hex(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d), (x) => x.toString(16).padStart(2, "0")).join("");
}

/** User closed the account picker: not an error worth a fallback. */
const cancelled = (e) => /cancel/i.test(String(e?.message || e?.code || ""));

export async function nativeGoogleSignIn(supabase, next = "/namaz") {
  try {
    const raw = randomNonce();
    const { idToken } = await AlAhsanNative.googleSignIn({ webClientId: GOOGLE_WEB_CLIENT_ID, nonce: await sha256Hex(raw) });
    if (!idToken) throw new Error("no id token");
    const { error } = await supabase.auth.signInWithIdToken({ provider: "google", token: idToken, nonce: raw });
    if (error) throw error;
    return { ok: true };
  } catch (e) {
    if (cancelled(e)) return { ok: false, cancelled: true };
    console.warn("Native Google sign-in failed, using the browser:", e?.message || e);
  }
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${PUBLIC_SITE_URL}/namaz/app-auth?next=${encodeURIComponent(next)}`, skipBrowserRedirect: true },
  });
  if (error || !data?.url) return { ok: false, error: error?.message || "sign-in failed" };
  await Browser.open({ url: data.url, presentationStyle: "fullscreen" });
  return { ok: true, pending: true };
}

/** bd.org.alahsan.namaz://auth?code=…&next=/namaz → session in the app (PKCE exchange). */
export async function completeAppAuth(supabase, url) {
  if (!String(url || "").startsWith(`${APP_SCHEME}://auth`)) return null;
  let params;
  try { params = new URL(String(url).replace(`${APP_SCHEME}://`, "https://app.local/")).searchParams; } catch { return { ok: false }; }
  try { await Browser.close(); } catch { /* already closed */ }
  const code = params.get("code");
  const next = params.get("next");
  if (!code) return { ok: false, error: params.get("error_description") || "no code" };
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  return { ok: !error, error: error?.message, next: next && /^\/(?!\/)/.test(next) ? next : "/namaz" };
}
