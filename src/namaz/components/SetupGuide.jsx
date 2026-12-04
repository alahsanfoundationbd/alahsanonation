/* eslint-disable react/prop-types */
import { FaCheckCircle } from "react-icons/fa";
import { localNumber } from "../i18n";

/**
 * Step-by-step setup checklist. Each step: { title, body, done?, action? }.
 * `done` true shows a green check; undefined means an informational step.
 * Opens automatically until every trackable step is done.
 */
const SetupGuide = ({ title, steps, lang = "bn", tip, doneLabel }) => {
  const tracked = steps.filter((s) => typeof s.done === "boolean");
  const doneCount = tracked.filter((s) => s.done).length;
  const allDone = tracked.length > 0 && doneCount === tracked.length;
  const pct = tracked.length ? Math.round((doneCount / tracked.length) * 100) : 0;
  return (
    <details open={!allDone} className="group rounded-2xl border border-blue-200 bg-blue-50/60 p-4 shadow-sm dark:border-blue-500/30 dark:bg-blue-500/5 sm:p-5">
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2">
        <span className="text-base font-semibold text-gray-800 dark:text-slate-100">{title}</span>
        <span className="flex items-center gap-2 text-xs font-medium text-gray-600 dark:text-slate-300">
          {allDone ? <span className="text-blue-700 dark:text-blue-400">{doneLabel}</span>
            : <span>{localNumber(doneCount, lang)}/{localNumber(tracked.length, lang)}</span>}
          <span className="transition group-open:rotate-180">▾</span>
        </span>
      </summary>
      {tracked.length > 0 && (
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-blue-100 dark:bg-slate-700">
          <div className="h-full rounded-full bg-blue-500 transition-all" style={{ width: `${pct}%` }} />
        </div>
      )}
      <ol className="mt-4 space-y-3">
        {steps.map((s, i) => (
          <li key={i} className="flex gap-3">
            <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${s.done ? "bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300" : "bg-primary text-white"}`}>
              {s.done ? <FaCheckCircle aria-label="done" /> : localNumber(i + 1, lang)}
            </span>
            <div className="min-w-0 flex-1 text-sm">
              <p className={`font-semibold ${s.done ? "text-blue-800 line-through decoration-blue-500/60 dark:text-blue-300" : "text-gray-800 dark:text-slate-100"}`}>{s.title}</p>
              {s.body && <p className="mt-0.5 text-gray-600 dark:text-slate-300">{s.body}</p>}
              {s.action && !s.done && <div className="mt-2">{s.action}</div>}
            </div>
          </li>
        ))}
      </ol>
      {tip && <p className="mt-4 rounded-lg bg-white/70 p-3 text-xs text-gray-600 dark:bg-slate-800/70 dark:text-slate-300">{tip}</p>}
    </details>
  );
};
export default SetupGuide;
