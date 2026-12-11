// Where the code runs: the website, or the Android app (Capacitor WebView, origin https://localhost).
import { Capacitor } from "@capacitor/core";

export const isNativeApp = () => {
  try { return Capacitor.isNativePlatform(); } catch { return false; }
};
export const nativePlatform = () => (isNativeApp() ? Capacitor.getPlatform() : "web");

/** Public address of the portal; email links and sign-in redirects must point here, not at the app's localhost. */
export const PUBLIC_SITE_URL = String(import.meta.env.VITE_PUBLIC_SITE_URL || "https://alahsanonation-nu.vercel.app").replace(/\/$/, "");

/** Origin for links that leave the device (emails, OAuth). */
export const siteOrigin = () => (isNativeApp() ? PUBLIC_SITE_URL : window.location.origin);

/** The site's own /api (Vercel functions) — relative on the web, absolute inside the app. */
export const apiBase = () => (isNativeApp() ? `${PUBLIC_SITE_URL}/api` : "/api");

/** Portal link → in-app path. Returns null for links that belong to another site. */
export function toAppPath(url, site = PUBLIC_SITE_URL, here = typeof window !== "undefined" ? window.location.host : "") {
  const u = String(url || "");
  if (!u) return null;
  if (u.startsWith("/") && !u.startsWith("//")) return u;
  try {
    const parsed = new URL(u);
    const hosts = [new URL(site).host, here].filter(Boolean);
    if (/^https?:$/.test(parsed.protocol) && hosts.includes(parsed.host)) return `${parsed.pathname}${parsed.search}${parsed.hash}` || "/";
  } catch { /* not a URL */ }
  return null;
}
