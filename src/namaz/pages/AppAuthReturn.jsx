// /namaz/app-auth — runs on the website after the browser Google sign-in started from the
// Android app. It hands only the one-time code back to the app; the app finishes the PKCE
// exchange with its own secret verifier, so this page never sees or stores a session.
import { useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { Card } from "../components/ui";

const APP_SCHEME = "bd.org.alahsan.namaz";

export default function AppAuthReturn() {
  const [params] = useSearchParams();
  const target = useMemo(() => {
    const q = new URLSearchParams();
    for (const k of ["code", "next", "error", "error_description"]) if (params.get(k)) q.set(k, params.get(k));
    return `${APP_SCHEME}://auth?${q}`;
  }, [params]);
  useEffect(() => { window.location.replace(target); }, [target]);
  return (
    <Card className="mx-auto max-w-md text-center">
      <h2 className="text-xl font-bold text-primary">আল-আহসান নামাজ অ্যাপে ফিরে যাচ্ছি…</h2>
      <p className="mt-2 text-sm text-gray-600">অ্যাপ নিজে থেকে না খুললে নিচের বোতাম চাপুন।</p>
      <a href={target} className="mt-4 inline-flex min-h-[48px] items-center rounded-xl bg-primary px-6 font-semibold text-white">অ্যাপ খুলুন</a>
    </Card>
  );
}
