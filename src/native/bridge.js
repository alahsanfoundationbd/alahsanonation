// The app's own small Android plugin (android/.../AlAhsanNativePlugin.java).
import { registerPlugin } from "@capacitor/core";

export const AlAhsanNative = registerPlugin("AlAhsanNative");

let infoCache = null;
/** App version, Android version, whether Firebase (google-services.json) is built in. */
export async function nativeInfo() {
  if (infoCache) return infoCache;
  try { infoCache = await AlAhsanNative.info(); } catch { infoCache = { hasFirebase: false, versionName: "", sdkInt: 0, manufacturer: "", model: "" }; }
  return infoCache;
}
