# আল-আহসান নামাজ: Android অ্যাপ

বিদ্যমান পোর্টালই Capacitor 8 দিয়ে Android অ্যাপ হয়েছে। ওয়েবসাইটের build (`dist/`) অ্যাপের ভেতরে
Android System WebView-তে চলে, তাই এটি কোনো browser wrapper/TWA নয়। Notification ও Permission native।

- Package ID: `bd.org.alahsan.namaz` · App name: AL AHSAN NAMAZ
- Android 7.0 (API 24) থেকে Android 16 (API 36) · target SDK 36 (Google Play-র বর্তমান শর্ত)

## নোটিফিকেশন কীভাবে চলে

| বার্তা | কোথা থেকে | অফলাইনে |
|---|---|---|
| ওয়াক্ত শুরু/আজান, আগাম রিমাইন্ডার, জামাত পর্যন্ত ৫ মিনিটের ধাপ, ব্যক্তিগত রিমাইন্ডার | সার্ভারের বিদ্যমান scheduler যে job বানায়, ফোন `device-sync` দিয়ে পরের কয়েক ঘণ্টারগুলো এনে **local notification** হিসেবে সাজিয়ে রাখে | আসে |
| সার্ভারের পরিকল্পনার বাইরে (ইন্টারনেট দীর্ঘ সময় নেই) | ফোনের নিজের prayer engine (একই `prayerCore.js`) থেকে শুধু আজান | আসে |
| ঘোষণা, টেস্ট, উত্তর-ধন্যবাদ ইত্যাদি | সার্ভার → **Firebase (FCM)** | না (ইন্টারনেট লাগে) |

- নতুন কোনো scheduler/engine নেই। সময়ের উৎস বিদ্যমান prayer engine, job বানায় বিদ্যমান scheduler।
- ফোন যে job নিশ্চিত করেছে (`native_device_jobs`), dispatcher সেটা ওই ফোনে FCM-এ আর পাঠায় না।
  ওয়েব ব্রাউজারের Web Push আগের মতোই চলে। তাই একই নোটিফিকেশন দুবার আসে না।
- অ্যাপ খুললে, সামনে আনলে, প্রতি ঘণ্টায়, মসজিদ/জামাত/হাজিরা বদলালে আবার sync হয়। ফোন restart হলে
  Capacitor-এর boot receiver সাজানো notification ফিরিয়ে আনে।
- Channel: আজান (অ্যাপের ভেতরের `res/raw/adhan.mp3`), নামাজ ও জামাত রিমাইন্ডার, ঘোষণা, সাধারণ।
  ব্যবহারকারী Android Settings-এ প্রতিটি আলাদা বদলাতে পারেন।
- কোনো foreground/background service চলে না; শুধু Android-এর alarm।
- **সীমা:** ফোনে "Force stop" করলে Android সব alarm মুছে দেয়, অ্যাপ আবার খোলা পর্যন্ত রিমাইন্ডার আসে না।
  কিছু ফোন (Xiaomi, Oppo, Vivo, Realme, Samsung) battery saver-এ alarm দেরি করায়; Permission পাতায়
  Battery optimization বন্ধ করার বোতাম আছে।

## Permission

প্রথম চালুতে বাংলায় বুঝিয়ে শুধু Notification ও Location চাওয়া হয় (দুটোই বাদ দেওয়া যায়)।
Settings → অ্যাপ পারমিশন (`/namaz/permissions`) পাতায় প্রতিটির নাম, কেন দরকার, কোন ফিচারে লাগে,
অবস্থা এবং Android Settings খোলার বোতাম আছে। অ্যাপে ফিরলে অবস্থা নিজে থেকে হালনাগাদ হয়।

Manifest-এ আছে: INTERNET, ACCESS_NETWORK_STATE, POST_NOTIFICATIONS, VIBRATE, WAKE_LOCK,
RECEIVE_BOOT_COMPLETED, SCHEDULE_EXACT_ALARM, ACCESS_COARSE/FINE_LOCATION।
Camera, Microphone, Background Location নেই, কারণ এমন কোনো ফিচার নেই।

## যা আপনাকে দিতে হবে

### ১. ডাটাবেস ও ফাংশন (মার্জের পর)
1. GitHub Actions → "Setup Namaz backend" চালান (নতুন migration `20261211000100_namaz_native_android.sql`;
   নিরাপদ, বারবার চালানো যায়, কিছু মোছে না)।
2. GitHub Actions → "Deploy Supabase functions" চালান (নতুন `device-sync` সহ)।

### ২. Firebase (ঘোষণার push-এর জন্য; না দিলেও নামাজের রিমাইন্ডার চলে)
1. https://console.firebase.google.com → Add project (বা বিদ্যমান) → Add app → Android → package `bd.org.alahsan.namaz`।
2. `google-services.json` ডাউনলোড করে পুরো লেখাটা GitHub → Settings → Secrets → Actions-এ
   `GOOGLE_SERVICES_JSON` নামে রাখুন।
3. Firebase → Project settings → Service accounts → Generate new private key। সেই JSON-এর পুরো লেখা
   Supabase → Edge Functions → Secrets-এ `FCM_SERVICE_ACCOUNT_JSON` নামে রাখুন। এটা কখনো অ্যাপ বা রিপোতে নয়।

### ৩. Release signing (Play Store / signed APK)
```bash
keytool -genkeypair -v -keystore release.jks -alias alahsan -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 release.jks   # এই লেখাটা secret-এ
```
GitHub Secrets: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`।
keystore ফাইল নিরাপদে রাখুন; হারালে Play Store-এ আপডেট দেওয়া যাবে না।

### ৪. Native Google Sign-In
Google Cloud Console (যে প্রজেক্টে Supabase-এর Google web client আছে) → Credentials → Create OAuth client →
Android → package `bd.org.alahsan.namaz` → SHA-1:
- debug APK: workflow-এর debug keystore-এর SHA-1 (প্রতি runner-এ ভিন্ন হতে পারে, তাই release দিয়ে পরীক্ষাই ভালো)
- release: `keytool -list -v -keystore release.jks -alias alahsan`
- Play Store থেকে দিলে Play Console → App integrity-র "App signing key" SHA-1-ও যোগ করুন।

এটা না থাকলে অ্যাপ নিজে থেকেই browser-এ Google লগইন খোলে এবং `/namaz/app-auth` হয়ে অ্যাপে ফেরে
(PKCE; কোড অন্য অ্যাপ পেলেও কাজে লাগাতে পারে না)।

## Build
`.github/workflows/android-app.yml`:
- সবসময় Debug APK। চারটি signing secret থাকলে signed Release APK + AAB।
- Artifacts-এ ৩০ দিন থাকে। `v1.0.0`-এর মতো tag push করলে GitHub Release-এ ফাইলগুলো যুক্ত হয়।
- versionCode = 100 + run number, versionName = tag (না হলে `1.0.<run>`)।

লোকালি:
```bash
npm ci && npm run build && npx cap sync android
cd android && ./gradlew assembleDebug   # JDK 21 + Android SDK 36
```

## ফোনে পরীক্ষার চেকলিস্ট
1. APK install → খুলুন → splash, তারপর পোর্টাল। Back বোতাম আগের পাতায় যায়, খোলা dialog বন্ধ করে, হোম পাতায় চাপলে অ্যাপ পেছনে চলে যায়।
2. প্রথম চালুর পাতা: Notification "অনুমতি দিন" → Android-এর প্রশ্ন আসে। "পরে" চাপলেও অ্যাপ চলে।
3. Location deny করুন → Reminders পাতা থেকে জেলা বেছে নেওয়া যায়, ক্র্যাশ নয়।
4. Google দিয়ে লগইন → অ্যাপ বন্ধ করে খুলুন → লগইন থাকে।
5. Supabase → `native_devices` টেবিলে আপনার ফোনের সারি আছে (Firebase থাকলে `fcm_token` ভরা)।
6. Reminders পাতায় রিমাইন্ডার চালু করে মসজিদ বাছুন → ইন্টারনেট বন্ধ করলে অফলাইন স্ক্রিনে ফোনে সাজানো পরের নোটিফিকেশনগুলো দেখায়।
7. Airplane mode চালু করে পরের ওয়াক্ত পর্যন্ত অপেক্ষা → আজানের শব্দসহ notification আসে।
8. ফোন lock অবস্থায় ও অ্যাপ swipe করে বন্ধ করে একই পরীক্ষা।
9. ফোন restart → অ্যাপ না খুলেও পরের রিমাইন্ডার আসে।
10. ওয়েবসাইটে একই অ্যাকাউন্টে Web Push চালু থাকলে: ফোনে প্রতিটি রিমাইন্ডার একবারই আসে।
11. হাজিরা "পড়েছি" দিন → সেই ওয়াক্তের বাকি জামাত-ধাপ ফোন থেকে সরে যায়।
12. Admin → ঘোষণা পাঠান → Firebase থাকলে অ্যাপ বন্ধ অবস্থাতেও আসে।
13. Logout → `native_devices`-এ সারি inactive, আর কোনো notification নয়।
14. একদিন পর Settings → Battery-তে অ্যাপের খরচ দেখুন (১-২%-এর বেশি হওয়ার কথা নয়)।
