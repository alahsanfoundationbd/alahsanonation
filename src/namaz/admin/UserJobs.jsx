/* eslint-disable react/prop-types */
// Admin: every message of one user (last 3 days and next 2 days): when, how many,
// which channel, what stage, and its result. Waiting ones can be stopped.
import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { FiX } from "react-icons/fi";
import { useNamaz } from "../context/NamazContext";
import { Button, Spinner } from "../components/ui";
import { SECTION_BN, bnNum } from "./labels";
import { STAGE_BN } from "./brainHelpers";

const CH = { push: "ফোন", email: "জিমেইল", in_app: "ইনবক্স" };
const ST = { pending: "অপেক্ষায়", retry: "আবার চেষ্টা", processing: "যাচ্ছে", sent: "গেছে", failed: "ব্যর্থ", cancelled: "বাতিল", skipped: "বাদ" };
const when = (d) => (d ? new Intl.DateTimeFormat("bn-BD", { timeZone: "Asia/Dhaka", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(d)) : "—");

export default function UserJobs({ user, onClose }) {
  const { supabase } = useNamaz();
  const [rows, setRows] = useState(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_user_jobs", { _user: user.id, _limit: 300 });
    if (error) toast.error(error.message); else setRows(data || []);
  }, [supabase, user.id]);
  useEffect(() => { load(); }, [load]);
  const cancel = async (ids) => {
    const { data, error } = await supabase.rpc("admin_cancel_user_jobs", { _user: user.id, _ids: ids });
    if (error) return toast.error(error.message);
    toast.success(`${bnNum(data || 0)}টি বার্তা থামানো হয়েছে`);
    load();
  };
  const waiting = (rows || []).filter((r) => ["pending", "retry"].includes(r.status));
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="h-full w-full max-w-2xl overflow-y-auto bg-white p-4 shadow-xl dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h3 className="text-lg font-bold">{user.full_name || user.email}</h3>
            <p className="font-mono text-xs text-primary">{user.member_id}</p>
          </div>
          {waiting.length > 0 && <Button variant="danger" className="!min-h-0 !py-1 text-xs" onClick={() => cancel(null)}>অপেক্ষার {bnNum(waiting.length)}টি থামান</Button>}
          <Button variant="ghost" aria-label="বন্ধ" onClick={onClose}><FiX aria-hidden /></Button>
        </div>
        {!rows ? <Spinner /> : (
          <table className="w-full text-sm">
            <thead><tr className="text-xs text-gray-500"><th className="p-1.5 text-start">সময়</th><th className="p-1.5 text-start">কী</th><th className="p-1.5 text-start">মাধ্যম</th><th className="p-1.5 text-start">অবস্থা</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-gray-100 align-top dark:border-slate-700">
                  <td className="p-1.5 text-xs tabular-nums">{when(r.sent_at || r.scheduled_at)}</td>
                  <td className="p-1.5">
                    {r.prayer ? SECTION_BN[r.prayer] || r.prayer : ""} {STAGE_BN[r.stage] || r.stage || r.kind}
                    {r.step && r.total ? <span className="text-xs text-gray-500"> ({bnNum(r.step)}/{bnNum(r.total)})</span> : null}
                    {r.last_error && <span className="block text-xs text-gray-500">{r.last_error}</span>}
                  </td>
                  <td className="p-1.5 text-xs">{CH[r.channel] || r.channel}</td>
                  <td className="p-1.5 text-xs">{ST[r.status] || r.status}</td>
                  <td className="p-1.5">{["pending", "retry"].includes(r.status) && <Button variant="ghost" className="!min-h-0 !px-2 !py-0.5 text-xs" onClick={() => cancel([r.id])}>থামান</Button>}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={5} className="p-6 text-center text-gray-500">এই সময়ে কোনো বার্তা নেই</td></tr>}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
