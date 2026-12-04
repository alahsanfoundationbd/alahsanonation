import { useEffect, useRef, useState } from "react";
import { Helmet } from "react-helmet";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import { useBranding } from "../context/BrandingContext";
import { FaClock, FaMosque, FaBell, FaUserShield, FaExternalLinkAlt } from "react-icons/fa";
import ContactMessages from "../components/admin/ContactMessages";
import { compressImage } from "../utils/compressImage";

const tabs = [
  ["overview", "১. সাইট পরিচিতি ও থিম"],
  ["siteText", "২. সাইটের লেখা ও মেনু"],
  ["hero", "৩. হিরো স্লাইডার"],
  ["team", "৪. নির্বাহী কমিটি ও উদ্যোক্তা"],
  ["about", "৫. আমাদের সম্পর্কে পাতা"],
  ["howItWorks", "৬. বৈশিষ্ট্য ও বিভাগসমূহ"],
  ["testimonials", "৭. মানুষের অভিজ্ঞতা ও রিভিউ"],
  ["faqs", "৮. সাধারণ জিজ্ঞাসা (FAQ)"],
  ["contact", "৯. যোগাযোগ ও সোশ্যাল লিংক"],
  ["messages", "১০. যোগাযোগের বার্তা"],
  ["namazAdmin", "১১. নামাজ পোর্টাল কনসোল"],
];

const nextId = (list) => (list.length ? Math.max(...list.map((x) => Number(x.id) || 0)) : 0) + 1;

const AdminSettings = () => {
  const { settings, saveSettings, reloadSettings } = useBranding();
  const [section, setSection] = useState("overview");
  const [form, setFormState] = useState(settings);
  const [busy, setBusy] = useState(false);
  const dirty = useRef(false);
  const inputClass = "mt-2 w-full rounded-xl border border-gray-300 px-4 py-3 outline-primary";

  // Every edit marks the form as changed, so a background refresh never overwrites it.
  const setForm = (next) => {
    dirty.current = true;
    setFormState(next);
  };

  // Load the latest saved content from the server when the page opens.
  useEffect(() => {
    reloadSettings().catch(() => toast.error("সার্ভার থেকে সর্বশেষ তথ্য আনা যায়নি; ক্যাশ থেকে দেখানো হচ্ছে।"));
  }, [reloadSettings]);

  useEffect(() => {
    if (!dirty.current) setFormState(settings);
  }, [settings]);

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    const warn = (e) => {
      if (dirty.current) { e.preventDefault(); e.returnValue = ""; }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  // Uploaded pictures are resized and compressed in the browser before saving.
  const handleImageUpload = async (file, callback) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("শুধু ছবি (JPG, PNG, WebP) আপলোড করা যাবে।");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("ছবির আকার ১০ মেগাবাইটের নিচে হতে হবে।");
      return;
    }
    try {
      const dataUrl = await compressImage(file);
      callback(dataUrl);
      toast.success("ছবি যুক্ত হয়েছে। পরিবর্তন স্থায়ী করতে সংরক্ষণ করুন।");
    } catch {
      toast.error("ছবিটি পড়া যায়নি। অন্য ছবি চেষ্টা করুন।");
    }
  };

  const updateNested = (parent, field, value) => {
    setForm({ ...form, [parent]: { ...(form[parent] || {}), [field]: value } });
  };

  const handleSaveSettings = async (e) => {
    e?.preventDefault();
    try {
      setBusy(true);
      const saved = await saveSettings(form);
      dirty.current = false;
      setFormState(saved);
      toast.success("সংরক্ষিত হয়েছে। সাইটে এখনই দেখা যাবে।");
    } catch (err) {
      console.error(err);
      toast.error("সংরক্ষণ ব্যর্থ হয়েছে: " + (err.message || "অজ্ঞাত সমস্যা"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen bg-gray-50 py-8 px-4 sm:px-6">
      <Helmet>
        <title>অ্যাডমিন সেটিংস - {settings.siteName}</title>
      </Helmet>

      <div className="max-w-6xl mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">
              সাইট অ্যাডমিন সেটিংস
            </h1>
            <p className="text-sm text-gray-500 mt-1">
              আল-আহসান নামাজ পোর্টালের কন্টেন্ট, ব্র্যান্ডিং ও সেটিংস নিয়ন্ত্রণ করুন।
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/namaz/admin"
              className="btn btn-sm bg-primary hover:bg-blue-600 text-white border-none gap-2"
            >
              <FaUserShield /> নামাজ পোর্টাল কনসোল
            </Link>
            <Link
              to="/"
              className="btn btn-sm btn-outline gap-1"
            >
              সাইট দেখুন <FaExternalLinkAlt className="text-xs" />
            </Link>
          </div>
        </header>

        {/* Navigation Tabs */}
        <div className="flex gap-2 overflow-x-auto pb-2 border-b border-gray-200">
          {tabs.map(([id, label]) => (
            <button
              type="button"
              key={id}
              onClick={() => setSection(id)}
              className={`px-4 py-2 rounded-xl text-sm font-medium whitespace-nowrap transition ${
                section === id
                  ? "bg-primary text-white shadow-sm"
                  : "bg-white text-gray-600 hover:bg-gray-100 border border-gray-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Tab 1: Overview */}
        {section === "overview" && (
          <form onSubmit={handleSaveSettings} className="bg-white p-6 sm:p-8 rounded-2xl shadow-sm border border-gray-100 space-y-6">
            <h2 className="text-xl font-bold text-gray-900">১. সাইট পরিচিতি ও থিম</h2>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div>
                <label className="block text-sm font-medium text-gray-700">সাইটের নাম</label>
                <input
                  type="text"
                  value={form.siteName || ""}
                  placeholder="আল-আহসান নামাজ পোর্টাল"
                  onChange={(e) => setForm({ ...form, siteName: e.target.value })}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700">ফাউন্ডেশনের নাম</label>
                <input
                  type="text"
                  value={form.foundationName || ""}
                  placeholder="আল আহসান ফাউন্ডেশন বাংলাদেশ"
                  onChange={(e) => setForm({ ...form, foundationName: e.target.value })}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700">থিম প্রাইমারি কালার (Hex)</label>
                <div className="flex gap-3 items-center mt-2">
                  <input
                    type="color"
                    value={form.primaryColor || "#4A90E2"}
                    onChange={(e) => setForm({ ...form, primaryColor: e.target.value })}
                    className="h-11 w-14 rounded-lg cursor-pointer border border-gray-300"
                  />
                  <input
                    type="text"
                    value={form.primaryColor || "#4A90E2"}
                    onChange={(e) => setForm({ ...form, primaryColor: e.target.value })}
                    className="flex-1 rounded-xl border border-gray-300 px-4 py-3 outline-primary"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700">হোমপেজ পরিচিতি শিরোনাম</label>
              <input
                type="text"
                value={form.overviewTitle || ""}
                onChange={(e) => setForm({ ...form, overviewTitle: e.target.value })}
                className={inputClass}
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700">হোমপেজ পরিচিতি ও বৈশিষ্ট্যের বিবরণ</label>
              <textarea
                rows={6}
                value={form.overview || ""}
                onChange={(e) => setForm({ ...form, overview: e.target.value })}
                className={inputClass}
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                ওভারভিউ সেকশনের ছবি / মসজিদের ছবি
              </label>
              <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center">
                <div className="flex-1 w-full space-y-2">
                  <input
                    type="text"
                    value={form.overviewImage || ""}
                    placeholder="https://images.unsplash.com/... অথবা ছবি ফাইল আপলোড করুন"
                    onChange={(e) => setForm({ ...form, overviewImage: e.target.value })}
                    className={inputClass}
                  />
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      if (e.target.files?.[0]) {
                        handleImageUpload(e.target.files[0], (data) => setForm({ ...form, overviewImage: data }));
                      }
                    }}
                    className="file-input file-input-bordered file-input-sm w-full max-w-xs text-xs"
                  />
                </div>
                {form.overviewImage && (
                  <div className="w-24 h-24 rounded-xl overflow-hidden border border-gray-200 shrink-0 shadow-xs">
                    <img src={form.overviewImage} alt="Overview preview" className="w-full h-full object-cover" />
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-sm font-medium text-gray-700">পরিচিতি বাটনের লেখা</label>
                <input
                  type="text"
                  value={form.overviewButtonText || ""}
                  onChange={(e) => setForm({ ...form, overviewButtonText: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">পরিচিতি বাটনের লিংক</label>
                <input
                  type="text"
                  value={form.overviewButtonLink || ""}
                  onChange={(e) => setForm({ ...form, overviewButtonLink: e.target.value })}
                  className={inputClass}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="btn bg-primary text-white px-8 rounded-xl"
            >
              {busy ? "সংরক্ষণ হচ্ছে..." : "পরিবর্তন সংরক্ষণ করুন"}
            </button>
          </form>
        )}

        {/* Tab 2: Site Text & Menus */}
        {section === "siteText" && (
          <form onSubmit={handleSaveSettings} className="bg-white p-6 sm:p-8 rounded-2xl shadow-sm border border-gray-100 space-y-6">
            <h2 className="text-xl font-bold text-gray-900">২. সাইটের মেনুবার ও লেবেল</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-600">হোম মেনু</label>
                <input
                  type="text"
                  value={form.navHomeText || ""}
                  onChange={(e) => setForm({ ...form, navHomeText: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600">আজকের সময় মেনু</label>
                <input
                  type="text"
                  value={form.navNamazText || ""}
                  onChange={(e) => setForm({ ...form, navNamazText: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600">ক্যালেন্ডার মেনু</label>
                <input
                  type="text"
                  value={form.navCalendarText || ""}
                  onChange={(e) => setForm({ ...form, navCalendarText: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600">আমার মসজিদ মেনু</label>
                <input
                  type="text"
                  value={form.navMosqueText || ""}
                  onChange={(e) => setForm({ ...form, navMosqueText: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600">হাজিরা মেনু</label>
                <input
                  type="text"
                  value={form.navTrackerText || ""}
                  onChange={(e) => setForm({ ...form, navTrackerText: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600">রিমাইন্ডার মেনু</label>
                <input
                  type="text"
                  value={form.navRemindersText || ""}
                  onChange={(e) => setForm({ ...form, navRemindersText: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600">ড্যাশবোর্ড মেনু</label>
                <input
                  type="text"
                  value={form.navDashboardText || ""}
                  onChange={(e) => setForm({ ...form, navDashboardText: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600">ফাউন্ডেশন এক্সটার্নাল মেনু</label>
                <input
                  type="text"
                  value={form.navFoundationText || ""}
                  onChange={(e) => setForm({ ...form, navFoundationText: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600">আমাদের সম্পর্কে মেনু</label>
                <input
                  type="text"
                  value={form.navAboutText || ""}
                  onChange={(e) => setForm({ ...form, navAboutText: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600">যোগাযোগ মেনু</label>
                <input
                  type="text"
                  value={form.navContactText || ""}
                  onChange={(e) => setForm({ ...form, navContactText: e.target.value })}
                  className={inputClass}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="btn bg-primary text-white px-8 rounded-xl"
            >
              {busy ? "সংরক্ষণ হচ্ছে..." : "মেনু সংরক্ষণ করুন"}
            </button>
          </form>
        )}

        {/* Tab 3: Hero Slider */}
        {section === "hero" && (
          <form onSubmit={handleSaveSettings} className="bg-white p-6 sm:p-8 rounded-2xl shadow-sm border border-gray-100 space-y-6">
            <div className="flex justify-between items-center">
              <h2 className="text-xl font-bold text-gray-900">৩. হিরো স্লাইডার কনটেন্ট</h2>
              <button
                type="button"
                onClick={() => {
                  const slides = form.heroSlides || [];
                  const newId = (slides.length ? Math.max(...slides.map((s) => s.id || 0)) : 0) + 1;
                  setForm({
                    ...form,
                    heroSlides: [
                      ...slides,
                      {
                        id: newId,
                        image: "",
                        heading: "নতুন স্লাইড",
                        description: "স্লাইডের বিবরণ লিখুন।",
                        buttonLabel: "আজকের সময়",
                        buttonLink: "/namaz",
                      },
                    ],
                  });
                }}
                className="btn btn-sm btn-outline text-primary"
              >
                + নতুন স্লাইড যোগ করুন
              </button>
            </div>

            <div className="space-y-6">
              {(form.heroSlides || []).map((slide, idx) => (
                <div key={slide.id || idx} className="p-5 border border-gray-200 rounded-xl bg-gray-50/50 space-y-4">
                  <div className="flex justify-between items-center">
                    <span className="font-bold text-sm text-gray-700">স্লাইড #{idx + 1}</span>
                    <button
                      type="button"
                      onClick={() => {
                        const updated = form.heroSlides.filter((_, i) => i !== idx);
                        setForm({ ...form, heroSlides: updated });
                      }}
                      className="text-primary text-xs hover:underline"
                    >
                      মুছে ফেলুন
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-semibold text-gray-600">শিরোনাম</label>
                      <input
                        type="text"
                        value={slide.heading || ""}
                        placeholder="আল-আহসান নামাজ পোর্টাল"
                        onChange={(e) => {
                          const updated = [...form.heroSlides];
                          updated[idx] = { ...slide, heading: e.target.value };
                          setForm({ ...form, heroSlides: updated });
                        }}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-gray-600">ফাউন্ডেশনের ট্যাগ বা নাম</label>
                      <input
                        type="text"
                        value={slide.foundationName || ""}
                        placeholder="আল আহসান ফাউন্ডেশন বাংলাদেশ"
                        onChange={(e) => {
                          const updated = [...form.heroSlides];
                          updated[idx] = { ...slide, foundationName: e.target.value };
                          setForm({ ...form, heroSlides: updated });
                        }}
                        className={inputClass}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-gray-600 mb-1 block">
                      স্লাইডের মসজিদের ছবি (URL বা ডিভাইস থেকে আপলোড)
                    </label>
                    <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
                      <div className="flex-1 w-full space-y-2">
                        <input
                          type="text"
                          value={slide.image || ""}
                          placeholder="https://images.unsplash.com/... অথবা ছবি আপলোড করুন"
                          onChange={(e) => {
                            const updated = [...form.heroSlides];
                            updated[idx] = { ...slide, image: e.target.value };
                            setForm({ ...form, heroSlides: updated });
                          }}
                          className={inputClass}
                        />
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => {
                            if (e.target.files?.[0]) {
                              handleImageUpload(e.target.files[0], (data) => {
                                const updated = [...form.heroSlides];
                                updated[idx] = { ...slide, image: data };
                                setForm({ ...form, heroSlides: updated });
                              });
                            }
                          }}
                          className="file-input file-input-bordered file-input-sm w-full max-w-xs text-xs"
                        />
                      </div>
                      {slide.image && (
                        <div className="w-20 h-20 rounded-xl overflow-hidden border border-gray-200 shrink-0 shadow-xs">
                          <img src={slide.image} alt={`Slide ${idx + 1}`} className="w-full h-full object-cover" />
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-semibold text-gray-600">বাটন লেবেল ও লিংক</label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={slide.buttonLabel || ""}
                          placeholder="বাটন টেক্সট"
                          onChange={(e) => {
                            const updated = [...form.heroSlides];
                            updated[idx] = { ...slide, buttonLabel: e.target.value };
                            setForm({ ...form, heroSlides: updated });
                          }}
                          className={inputClass}
                        />
                        <input
                          type="text"
                          value={slide.buttonLink || ""}
                          placeholder="/namaz"
                          onChange={(e) => {
                            const updated = [...form.heroSlides];
                            updated[idx] = { ...slide, buttonLink: e.target.value };
                            setForm({ ...form, heroSlides: updated });
                          }}
                          className={inputClass}
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-gray-600">বিবরণ</label>
                    <textarea
                      rows={2}
                      value={slide.description || ""}
                      onChange={(e) => {
                        const updated = [...form.heroSlides];
                        updated[idx] = { ...slide, description: e.target.value };
                        setForm({ ...form, heroSlides: updated });
                      }}
                      className={inputClass}
                    />
                  </div>
                </div>
              ))}
            </div>

            <button
              type="submit"
              disabled={busy}
              className="btn bg-primary text-white px-8 rounded-xl"
            >
              {busy ? "সংরক্ষণ হচ্ছে..." : "স্লাইডার সংরক্ষণ করুন"}
            </button>
          </form>
        )}

        {/* Tab 4: Team */}
        {section === "team" && (
          <form onSubmit={handleSaveSettings} className="bg-white p-6 sm:p-8 rounded-2xl shadow-sm border border-gray-100 space-y-6">
            <h2 className="text-xl font-bold text-gray-900">৪. উদ্যোক্তা ও নির্বাহী টিম</h2>

            <div className="space-y-4">
              {(form.about?.teamMembers || []).map((m, idx) => (
                <div key={m.id || idx} className="p-4 border border-gray-200 rounded-xl grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="text-xs font-semibold text-gray-600">নাম</label>
                    <input
                      type="text"
                      value={m.name || ""}
                      onChange={(e) => {
                        const members = [...(form.about?.teamMembers || [])];
                        members[idx] = { ...m, name: e.target.value };
                        updateNested("about", "teamMembers", members);
                      }}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-gray-600">পদবি</label>
                    <input
                      type="text"
                      value={m.role || ""}
                      onChange={(e) => {
                        const members = [...(form.about?.teamMembers || [])];
                        members[idx] = { ...m, role: e.target.value };
                        updateNested("about", "teamMembers", members);
                      }}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-gray-600">বায়ো / বিবরণ</label>
                    <input
                      type="text"
                      value={m.bio || ""}
                      onChange={(e) => {
                        const members = [...(form.about?.teamMembers || [])];
                        members[idx] = { ...m, bio: e.target.value };
                        updateNested("about", "teamMembers", members);
                      }}
                      className={inputClass}
                    />
                  </div>
                  <div className="md:col-span-3 flex flex-wrap items-end gap-3">
                    {m.image && <img src={m.image} alt={m.name || "সদস্য"} className="h-14 w-14 rounded-full object-cover border border-gray-200" />}
                    <div className="flex-1 min-w-[220px]">
                      <label className="text-xs font-semibold text-gray-600">ছবির লিংক (https://…) অথবা আপলোড</label>
                      <input
                        type="url"
                        value={m.image && !m.image.startsWith("data:") ? m.image : ""}
                        placeholder={m.image?.startsWith("data:") ? "আপলোড করা ছবি" : "https://"}
                        onChange={(e) => {
                          const members = [...(form.about?.teamMembers || [])];
                          members[idx] = { ...m, image: e.target.value };
                          updateNested("about", "teamMembers", members);
                        }}
                        className={inputClass}
                      />
                    </div>
                    <input
                      type="file"
                      accept="image/*"
                      aria-label="সদস্যের ছবি আপলোড"
                      className="file-input file-input-bordered file-input-sm"
                      onChange={(e) => handleImageUpload(e.target.files[0], (data) => {
                        const members = [...(form.about?.teamMembers || [])];
                        members[idx] = { ...m, image: data };
                        updateNested("about", "teamMembers", members);
                      })}
                    />
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost text-primary"
                      onClick={() => updateNested("about", "teamMembers", (form.about?.teamMembers || []).filter((_, i) => i !== idx))}
                    >
                      মুছুন
                    </button>
                  </div>
                </div>
              ))}
              {(form.about?.teamMembers || []).length === 0 && (
                <p className="text-sm text-gray-500">এখনো কোনো সদস্য নেই। নিচের বোতাম দিয়ে যোগ করুন; সদস্য না থাকলে ‘আমাদের সম্পর্কে’ পাতায় টিম অংশটি দেখানো হয় না।</p>
              )}
            </div>
            <button
              type="button"
              className="btn btn-sm btn-outline border-primary text-primary"
              onClick={() => {
                const members = form.about?.teamMembers || [];
                updateNested("about", "teamMembers", [...members, { id: nextId(members), name: "", role: "", bio: "", image: "" }]);
              }}
            >
              + নতুন সদস্য যোগ করুন
            </button>

            <button
              type="submit"
              disabled={busy}
              className="btn bg-primary text-white px-8 rounded-xl"
            >
              {busy ? "সংরক্ষণ হচ্ছে..." : "টিম তথ্য সংরক্ষণ করুন"}
            </button>
          </form>
        )}

        {/* Tab 5: About Page */}
        {section === "about" && (
          <form onSubmit={handleSaveSettings} className="bg-white p-6 sm:p-8 rounded-2xl shadow-sm border border-gray-100 space-y-6">
            <h2 className="text-xl font-bold text-gray-900">৫. আমাদের সম্পর্কে পাতা</h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-semibold text-gray-600">হেডার শিরোনাম</label>
                <input
                  type="text"
                  value={form.about?.headerTitle || ""}
                  onChange={(e) => updateNested("about", "headerTitle", e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600">হেডার সাবটাইটেল</label>
                <input
                  type="text"
                  value={form.about?.headerSubtitle || ""}
                  onChange={(e) => updateNested("about", "headerSubtitle", e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-gray-600">মিশন ও লক্ষ্য শিরোনাম</label>
              <input
                type="text"
                value={form.about?.missionTitle || ""}
                onChange={(e) => updateNested("about", "missionTitle", e.target.value)}
                className={inputClass}
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-gray-600">মিশন ও বৈশিষ্ট্যের বিবরণ (বুলেট পয়েন্টসহ)</label>
              <textarea
                rows={6}
                value={form.about?.missionText1 || ""}
                onChange={(e) => updateNested("about", "missionText1", e.target.value)}
                className={inputClass}
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-gray-600">আমাদের স্বপ্ন (Vision)</label>
              <textarea
                rows={3}
                value={form.about?.visionText || ""}
                onChange={(e) => updateNested("about", "visionText", e.target.value)}
                className={inputClass}
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="btn bg-primary text-white px-8 rounded-xl"
            >
              {busy ? "সংরক্ষণ হচ্ছে..." : "সম্পর্কে পাতা সংরক্ষণ করুন"}
            </button>
          </form>
        )}

        {/* Tab 6: How It Works & Divisions */}
        {section === "howItWorks" && (
          <form onSubmit={handleSaveSettings} className="bg-white p-6 sm:p-8 rounded-2xl shadow-sm border border-gray-100 space-y-6">
            <h2 className="text-xl font-bold text-gray-900">৬. যেভাবে কাজ করে ও পোর্টাল ফিচার</h2>

            <div>
              <label className="text-xs font-semibold text-gray-600">সেকশন শিরোনাম</label>
              <input
                type="text"
                value={form.howItWorks?.title || ""}
                onChange={(e) => updateNested("howItWorks", "title", e.target.value)}
                className={inputClass}
              />
            </div>

            <div className="space-y-4">
              {(form.howItWorks?.steps || []).map((step, idx) => (
                <div key={step.id || idx} className="p-4 border border-gray-200 rounded-xl grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="text-xs font-semibold text-gray-600">ধাপ #{idx + 1} শিরোনাম</label>
                    <input
                      type="text"
                      value={step.title || ""}
                      onChange={(e) => {
                        const steps = [...(form.howItWorks?.steps || [])];
                        steps[idx] = { ...step, title: e.target.value };
                        updateNested("howItWorks", "steps", steps);
                      }}
                      className={inputClass}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="text-xs font-semibold text-gray-600">বিবরণ</label>
                    <input
                      type="text"
                      value={step.description || ""}
                      onChange={(e) => {
                        const steps = [...(form.howItWorks?.steps || [])];
                        steps[idx] = { ...step, description: e.target.value };
                        updateNested("howItWorks", "steps", steps);
                      }}
                      className={inputClass}
                    />
                  </div>
                </div>
              ))}
            </div>

            <button
              type="submit"
              disabled={busy}
              className="btn bg-primary text-white px-8 rounded-xl"
            >
              {busy ? "সংরক্ষণ হচ্ছে..." : "ফিচার তথ্য সংরক্ষণ করুন"}
            </button>
          </form>
        )}

        {/* Tab 7: Testimonials */}
        {section === "testimonials" && (
          <form onSubmit={handleSaveSettings} className="bg-white p-6 sm:p-8 rounded-2xl shadow-sm border border-gray-100 space-y-6">
            <h2 className="text-xl font-bold text-gray-900">৭. ব্যবহারকারীদের অভিজ্ঞতা ও রিভিউ</h2>

            <div className="space-y-4">
              {(form.testimonials?.items || []).map((item, idx) => (
                <div key={item.id || idx} className="p-4 border border-gray-200 rounded-xl space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-xs font-semibold text-gray-600">নাম</label>
                      <input
                        type="text"
                        value={item.name || ""}
                        onChange={(e) => {
                          const items = [...(form.testimonials?.items || [])];
                          items[idx] = { ...item, name: e.target.value };
                          updateNested("testimonials", "items", items);
                        }}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-gray-600">ভূমিকা / অবস্থান</label>
                      <input
                        type="text"
                        value={item.role || ""}
                        onChange={(e) => {
                          const items = [...(form.testimonials?.items || [])];
                          items[idx] = { ...item, role: e.target.value };
                          updateNested("testimonials", "items", items);
                        }}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-gray-600">শহর</label>
                      <input
                        type="text"
                        value={item.location || ""}
                        onChange={(e) => {
                          const items = [...(form.testimonials?.items || [])];
                          items[idx] = { ...item, location: e.target.value };
                          updateNested("testimonials", "items", items);
                        }}
                        className={inputClass}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-gray-600">শিরোনাম</label>
                    <input
                      type="text"
                      value={item.title || ""}
                      onChange={(e) => {
                        const items = [...(form.testimonials?.items || [])];
                        items[idx] = { ...item, title: e.target.value };
                        updateNested("testimonials", "items", items);
                      }}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-gray-600">মতামত</label>
                    <textarea
                      rows={2}
                      value={item.message || ""}
                      onChange={(e) => {
                        const items = [...(form.testimonials?.items || [])];
                        items[idx] = { ...item, message: e.target.value };
                        updateNested("testimonials", "items", items);
                      }}
                      className={inputClass}
                    />
                  </div>
                  <div className="text-end">
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost text-primary"
                      onClick={() => updateNested("testimonials", "items", (form.testimonials?.items || []).filter((_, i) => i !== idx))}
                    >
                      এই রিভিউ মুছুন
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-sm btn-outline border-primary text-primary"
              onClick={() => {
                const items = form.testimonials?.items || [];
                updateNested("testimonials", "items", [...items, { id: nextId(items), name: "", role: "ব্যবহারকারী", location: "", title: "", message: "", image: "" }]);
              }}
            >
              + নতুন রিভিউ যোগ করুন
            </button>

            <button
              type="submit"
              disabled={busy}
              className="btn bg-primary text-white px-8 rounded-xl"
            >
              {busy ? "সংরক্ষণ হচ্ছে..." : "রিভিউ সংরক্ষণ করুন"}
            </button>
          </form>
        )}

        {/* Tab 8: FAQs */}
        {section === "faqs" && (
          <form onSubmit={handleSaveSettings} className="bg-white p-6 sm:p-8 rounded-2xl shadow-sm border border-gray-100 space-y-6">
            <h2 className="text-xl font-bold text-gray-900">৮. সাধারণ জিজ্ঞাসা (FAQ)</h2>

            <div className="space-y-4">
              {(form.faqs?.items || []).map((faq, idx) => (
                <div key={faq.id || idx} className="p-4 border border-gray-200 rounded-xl space-y-3">
                  <div>
                    <label className="text-xs font-semibold text-gray-600">প্রশ্ন #{idx + 1}</label>
                    <input
                      type="text"
                      value={faq.question || ""}
                      onChange={(e) => {
                        const items = [...(form.faqs?.items || [])];
                        items[idx] = { ...faq, question: e.target.value };
                        updateNested("faqs", "items", items);
                      }}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-gray-600">উত্তর</label>
                    <textarea
                      rows={2}
                      value={faq.answer || ""}
                      onChange={(e) => {
                        const items = [...(form.faqs?.items || [])];
                        items[idx] = { ...faq, answer: e.target.value };
                        updateNested("faqs", "items", items);
                      }}
                      className={inputClass}
                    />
                  </div>
                  <div className="text-end">
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost text-primary"
                      onClick={() => updateNested("faqs", "items", (form.faqs?.items || []).filter((_, i) => i !== idx))}
                    >
                      এই প্রশ্ন মুছুন
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-sm btn-outline border-primary text-primary"
              onClick={() => {
                const items = form.faqs?.items || [];
                updateNested("faqs", "items", [...items, { id: nextId(items), question: "", answer: "" }]);
              }}
            >
              + নতুন প্রশ্ন যোগ করুন
            </button>

            <button
              type="submit"
              disabled={busy}
              className="btn bg-primary text-white px-8 rounded-xl"
            >
              {busy ? "সংরক্ষণ হচ্ছে..." : "জিজ্ঞাসা সংরক্ষণ করুন"}
            </button>
          </form>
        )}

        {/* Tab 9: Contact */}
        {section === "contact" && (
          <form onSubmit={handleSaveSettings} className="bg-white p-6 sm:p-8 rounded-2xl shadow-sm border border-gray-100 space-y-6">
            <h2 className="text-xl font-bold text-gray-900">৯. যোগাযোগ ও সোশ্যাল লিংক</h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-semibold text-gray-600">হেল্পলাইন ফোন নম্বর</label>
                <input
                  type="text"
                  value={form.contact?.phone || ""}
                  onChange={(e) => updateNested("contact", "phone", e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600">ইমেইল</label>
                <input
                  type="email"
                  value={form.contact?.email || ""}
                  onChange={(e) => updateNested("contact", "email", e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600">ঠিকানা</label>
                <input
                  type="text"
                  value={form.contact?.address || ""}
                  onChange={(e) => updateNested("contact", "address", e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600">কপিরাইট টেক্সট</label>
                <input
                  type="text"
                  value={form.contact?.copyrightText || ""}
                  onChange={(e) => updateNested("contact", "copyrightText", e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="text-xs font-semibold text-gray-600">Facebook URL</label>
                <input
                  type="url"
                  value={form.contact?.facebookUrl || ""}
                  onChange={(e) => updateNested("contact", "facebookUrl", e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600">Twitter (X) URL</label>
                <input
                  type="url"
                  value={form.contact?.twitterUrl || ""}
                  onChange={(e) => updateNested("contact", "twitterUrl", e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600">Instagram URL</label>
                <input
                  type="url"
                  value={form.contact?.instagramUrl || ""}
                  onChange={(e) => updateNested("contact", "instagramUrl", e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="btn bg-primary text-white px-8 rounded-xl"
            >
              {busy ? "সংরক্ষণ হচ্ছে..." : "যোগাযোগ তথ্য সংরক্ষণ করুন"}
            </button>
          </form>
        )}

        {section === "messages" && <ContactMessages />}

        {/* Tab 11: Namaz Admin Quick Console */}
        {section === "namazAdmin" && (
          <div className="bg-white p-6 sm:p-8 rounded-2xl shadow-sm border border-gray-100 space-y-6">
            <h2 className="text-xl font-bold text-gray-900">১১. নামাজ পোর্টাল নিয়ন্ত্রণ ও টুলস</h2>
            <p className="text-gray-600 text-sm">
              নামাজ পোর্টালের সম্পূর্ণ ডেডিকেটেড অ্যাডমিন কনসোল থেকে ঘোষণা, পুশ নোটিফিকেশন, সিস্টেম অডিট ও সময়সূচির সেটিংস পরিচালনা করুন।
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mt-4">
              <Link
                to="/namaz/admin"
                className="p-5 rounded-2xl bg-slate-50 border border-gray-200 hover:border-primary/60 hover:bg-blue-50/40 transition flex flex-col justify-between"
              >
                <div>
                  <FaUserShield className="text-2xl text-primary mb-2" />
                  <h3 className="font-bold text-gray-900">সুপার অ্যাডমিন ড্যাশবোর্ড</h3>
                  <p className="text-xs text-gray-600 mt-1">ঘোষণা, সিস্টেম লগ এবং সামগ্রিক পরিসংখ্যান।</p>
                </div>
                <span className="text-xs font-semibold text-primary mt-4 inline-flex items-center gap-1">
                  কনসোল খুলুন →
                </span>
              </Link>

              <Link
                to="/namaz"
                className="p-5 rounded-2xl bg-slate-50 border border-gray-200 hover:border-primary/60 hover:bg-blue-50/40 transition flex flex-col justify-between"
              >
                <div>
                  <FaClock className="text-2xl text-primary mb-2" />
                  <h3 className="font-bold text-gray-900">আজকের সময়সূচি</h3>
                  <p className="text-xs text-gray-600 mt-1">চলমান ওয়াক্ত, পরবর্তী ওয়াক্ত এবং সময় কাউন্টডাউন।</p>
                </div>
                <span className="text-xs font-semibold text-primary mt-4 inline-flex items-center gap-1">
                  পরীক্ষা করুন →
                </span>
              </Link>

              <Link
                to="/namaz/admin/jamaat-calendar"
                className="p-5 rounded-2xl bg-slate-50 border border-gray-200 hover:border-primary/60 hover:bg-blue-50/40 transition flex flex-col justify-between"
              >
                <div>
                  <FaMosque className="text-2xl text-primary mb-2" />
                  <h3 className="font-bold text-gray-900">জামাতের ক্যালেন্ডার</h3>
                  <p className="text-xs text-gray-600 mt-1">মসজিদের তারিখভিত্তিক জামাতের সময় যোগ ও পরিবর্তন।</p>
                </div>
                <span className="text-xs font-semibold text-primary mt-4 inline-flex items-center gap-1">
                  জামাত ক্যালেন্ডার এডিট →
                </span>
              </Link>

              <Link
                to="/namaz/notifications"
                className="p-5 rounded-2xl bg-slate-50 border border-gray-200 hover:border-primary/60 hover:bg-blue-50/40 transition flex flex-col justify-between"
              >
                <div>
                  <FaBell className="text-2xl text-primary mb-2" />
                  <h3 className="font-bold text-gray-900">রিমাইন্ডার ও পুশ</h3>
                  <p className="text-xs text-gray-600 mt-1">ব্রাউজার পুশ ও ইমেইল নোটিফিকেশন চ্যানেল।</p>
                </div>
                <span className="text-xs font-semibold text-primary mt-4 inline-flex items-center gap-1">
                  রিমাইন্ডার দেখুন →
                </span>
              </Link>
            </div>
          </div>
        )}
      </div>
    </main>
  );
};

export default AdminSettings;
