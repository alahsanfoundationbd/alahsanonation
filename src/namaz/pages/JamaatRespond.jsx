import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useNamaz } from "../context/NamazContext";
import { Button, Card, Notice, Spinner } from "../components/ui";
import { prayerLabel } from "../lib/format";

/** Landing page for jamaat reminder links (email buttons, inbox, push body tap). */
const JamaatRespond = () => {
  const { lang, supabase } = useNamaz();
  const L = (bn, en) => (lang === "en" ? en : bn);
  const [params] = useSearchParams();
  const token = { u: params.get("u"), d: params.get("d"), p: params.get("p"), e: params.get("e"), s: params.get("s") };
  const [state, setState] = useState({ status: "idle" });
  const sentRef = useRef(false);

  const send = async (r) => {
    if (!supabase) return;
    setState({ status: "busy" });
    const { data, error } = await supabase.functions.invoke("jamaat-respond", { body: { ...token, r } });
    if (error || !data?.ok) setState({ status: "error" });
    else setState({ status: "done", response: r });
  };

  useEffect(() => {
    const r = params.get("r");
    if (r && supabase && !sentRef.current) { sentRef.current = true; send(r); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);

  if (!token.s || !token.p) return <Notice tone="red">{L("লিংকটি সঠিক নয়।", "This link is not valid.")}</Notice>;
  const prayer = prayerLabel(token.p, lang);

  return (
    <Card className="mx-auto max-w-lg text-center">
      <h2 className="text-xl font-bold">{L(`${prayer}-এর জামাত`, `${prayer} jamaat`)}</h2>
      <p className="mt-1 text-sm text-gray-500">{token.d}</p>
      {state.status === "busy" && <div className="py-6"><Spinner /></div>}
      {state.status === "error" && <div className="mt-4"><Notice tone="red">{L("লিংকের মেয়াদ শেষ বা সমস্যা হয়েছে। ট্র্যাকার থেকে নিজে চিহ্ন দিন।", "The link expired or something went wrong. Please mark it in your tracker.")}</Notice></div>}
      {state.status === "done" ? (
        <div className="mt-4 space-y-3">
          <Notice tone="green">
            {state.response === "going" ? L("জাযাকাল্লাহু খাইরান! জামাতে নামাজ হিসেবে ট্র্যাকারে লেখা হয়েছে।", "JazakAllahu khairan! Saved as prayed in jamaat.")
              : state.response === "prayed" ? L("আলহামদুলিল্লাহ! ট্র্যাকারে লেখা হয়েছে।", "Alhamdulillah! Saved to your tracker.")
              : L("ঠিক আছে, এই নামাজের রিমাইন্ডার বন্ধ হলো। পড়ার পর ট্র্যাকারে চিহ্ন দিতে ভুলবেন না।", "OK, reminders for this prayer stopped. Remember to mark it after you pray.")}
          </Notice>
          <Link to="/namaz/tracker" className="text-primary hover:underline">{L("আমার নামাজ ট্র্যাকার দেখুন", "Open my prayer tracker")}</Link>
        </div>
      ) : state.status !== "busy" && (
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Button onClick={() => send("going")}>{L("নামাজে যাচ্ছি", "Going to pray")}</Button>
          <Button onClick={() => send("prayed")}>{L("পড়েছি", "I prayed")}</Button>
          <Button variant="outline" onClick={() => send("later")}>{L("পরে পড়ব", "I'll pray later")}</Button>
        </div>
      )}
    </Card>
  );
};
export default JamaatRespond;
