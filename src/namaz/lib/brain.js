// Browser binding of the shared brain core (same code the Edge Functions use).
export {
  BRAIN_PRAYERS, BRAIN_KINDS, BRAIN_STAGES, USER_MODES, QUIET_LEVELS, MAX_STEPS, DEFAULT_BRAIN, SCHEDULE_PRAYERS,
  normalizeBrain, validatePersonalSchedule, endOfMonth, personalTimesForDate, userMosqueForDate,
  learnProfile, streaks, activeState, inQuietHours, modeSkipReason, stagePlan, pickContent, renderBrainMessage,
  periodSummary, rankLabel,
} from "../../../supabase/functions/_shared/brainCore.js";
