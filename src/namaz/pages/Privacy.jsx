// Privacy policy for the website and the Android app (Play Store needs a public URL: /namaz/privacy).
import { useNamaz } from "../context/NamazContext";
import { Card, SectionTitle } from "../components/ui";

const UPDATED = "2026-12-11";

const SECTIONS = [
  {
    bn: ["আমরা কী তথ্য রাখি", "Google বা ইমেইল দিয়ে লগইন করলে আপনার নাম ও ইমেইল; আপনার দেওয়া নামাজের হাজিরা, মসজিদ, জামাতের উত্তর ও রিমাইন্ডার সেটিং; নোটিফিকেশন পাঠাতে ব্রাউজারের Web Push ঠিকানা বা অ্যাপের Firebase ডিভাইস টোকেন, অ্যাপ সংস্করণ ও ফোনের মডেল।"],
    en: ["What we store", "Your name and email when you sign in with Google or email; the prayer attendance, mosque, jamaat answers and reminder settings you enter; the browser Web Push address or the app's Firebase device token, app version and phone model, to send notifications."],
  },
  {
    bn: ["লোকেশন", "আপনি অনুমতি দিলে শুধু নামাজের সময় হিসাব ও কাছের মসজিদ দেখাতে ফোনের অবস্থান ব্যবহার হয়। অ্যাপ বন্ধ থাকলে (ব্যাকগ্রাউন্ডে) লোকেশন নেওয়া হয় না। সেটিংসে শহর বেছে নিয়েও অ্যাপ চালানো যায়।"],
    en: ["Location", "Only with your permission, your location is used to calculate prayer times and show nearby mosques. It is never collected in the background. You can pick a city in settings instead."],
  },
  {
    bn: ["নোটিফিকেশন", "নামাজ, আজান ও জামাতের রিমাইন্ডার আগে থেকেই ফোনে সাজিয়ে রাখা হয়, যাতে ইন্টারনেট না থাকলেও আসে। ঘোষণা ও অন্যান্য বার্তা Google Firebase Cloud Messaging দিয়ে আসে। যেকোনো সময় নোটিফিকেশন বন্ধ করা যায়।"],
    en: ["Notifications", "Prayer, adhan and jamaat reminders are scheduled on the phone in advance so they arrive offline. Announcements come through Google Firebase Cloud Messaging. You can turn notifications off at any time."],
  },
  {
    bn: ["ক্যামেরা ও মাইক্রোফোন", "অ্যাপ ক্যামেরা বা মাইক্রোফোনের অনুমতি চায় না এবং ব্যবহার করে না।"],
    en: ["Camera and microphone", "The app does not request or use the camera or microphone."],
  },
  {
    bn: ["তথ্য কোথায় থাকে ও কারা দেখে", "তথ্য Supabase-এ সুরক্ষিতভাবে থাকে; প্রত্যেকে শুধু নিজের তথ্য দেখতে পারেন। মসজিদের অ্যাডমিন শুধু তাঁর মসজিদের জামাতের সারসংক্ষেপ দেখেন। আমরা কারও তথ্য বিক্রি করি না, বিজ্ঞাপনে ব্যবহার করি না।"],
    en: ["Where data lives and who sees it", "Data is stored securely in Supabase; each user sees only their own data. Mosque admins see only jamaat summaries for their mosque. We never sell data or use it for advertising."],
  },
  {
    bn: ["লগআউট ও তথ্য মুছে ফেলা", "লগআউট করলে সেই ফোন আপনার অ্যাকাউন্ট থেকে বিচ্ছিন্ন হয় এবং আর নোটিফিকেশন পায় না। অ্যাকাউন্ট ও সব তথ্য মুছতে ফাউন্ডেশনের সাথে যোগাযোগ পাতা থেকে অনুরোধ করুন।"],
    en: ["Sign-out and deletion", "Signing out detaches that phone from your account and it stops receiving notifications. To delete your account and all data, send a request through the foundation's contact page."],
  },
];

export default function Privacy() {
  const { lang } = useNamaz();
  const en = lang === "en";
  return (
    <div className="space-y-4">
      <SectionTitle>{en ? "Privacy policy" : "গোপনীয়তা নীতি"}</SectionTitle>
      <p className="text-sm text-gray-500 dark:text-slate-400">{en ? "Al-Ahsan Namaz Portal (website and Android app). Updated" : "আল-আহসান নামাজ পোর্টাল (ওয়েবসাইট ও Android অ্যাপ)। হালনাগাদ:"} {UPDATED}</p>
      {SECTIONS.map((s) => {
        const [title, body] = en ? s.en : s.bn;
        return (
          <Card key={s.en[0]}>
            <h2 className="mb-1 font-semibold text-gray-900 dark:text-white">{title}</h2>
            <p className="text-sm leading-relaxed text-gray-700 dark:text-slate-300">{body}</p>
          </Card>
        );
      })}
    </div>
  );
}
