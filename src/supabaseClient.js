import { createClient } from "@supabase/supabase-js";
import { apiBase, isNativeApp } from "./native/platform";
import { nativeBeforeSignOut } from "./native/notifications";

// Client-side environment variables in Vite
let supabaseUrl = import.meta.env.VITE_SUPABASE_URL || "";
let supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || "";

let clientInstance = null;

// Inside the Android app: PKCE sign-in (the browser fallback for Google hands back only a
// code), and logout first unlinks the phone and clears its scheduled reminders.
function makeClient() {
  const native = isNativeApp();
  const client = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: !native,
      flowType: native ? "pkce" : "implicit",
      storageKey: "ahf_supabase_auth",
    },
  });
  if (native) {
    const signOut = client.auth.signOut.bind(client.auth);
    client.auth.signOut = async (options) => {
      try { await nativeBeforeSignOut(client); } catch { /* never block logout */ }
      return signOut(options);
    };
  }
  return client;
}
let initPromise = null;

export const getSupabaseClient = async () => {
  if (clientInstance) return clientInstance;

  if (supabaseUrl && supabaseAnonKey) {
    clientInstance = makeClient();
    return clientInstance;
  }

  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const res = await fetch(`${apiBase()}?action=public-auth-config`);
      if (res.ok) {
        const data = await res.json();
        if (data?.supabaseUrl && data?.supabaseAnonKey) {
          supabaseUrl = data.supabaseUrl;
          supabaseAnonKey = data.supabaseAnonKey;
          clientInstance = makeClient();
          return clientInstance;
        }
      }
    } catch (e) {
      console.warn("Could not fetch public auth config:", e);
    }
    return null;
  })();

  return initPromise;
};

// Synchronous instance if already initialized or env vars available
export const getSyncSupabase = () => {
  if (clientInstance) return clientInstance;
  if (supabaseUrl && supabaseAnonKey) {
    clientInstance = makeClient();
    return clientInstance;
  }
  return null;
};
