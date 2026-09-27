// Settings with a cooling-off period: changes that make the blocker stricter apply
// immediately, changes that loosen it wait LOOSEN_DELAY_MS before taking effect.

import { DEFAULT_QUESTIONS, DEFAULT_RULES, DEFAULT_TEMPLATE } from "./jev.js";

const api = globalThis.browser ?? globalThis.chrome;

export const LOOSEN_DELAY_MS = 24 * 60 * 60 * 1000;

// Changes queued before this ID was introduced get applied once, immediately (requested
// 2026-09-27 to skip the wait on recommendations, subscriptions feed and Jev questions).
const APPLY_PENDING_ONCE_ID = "2026-09-27";

export const DEFAULTS = {
  jevKey: "",
  jevPaused: false, // videos fall back to the title patterns while paused
  jevQuestions: DEFAULT_QUESTIONS,
  jevRules: DEFAULT_RULES,
  stateTemplate: DEFAULT_TEMPLATE,
  blockedChannels: [], // channel IDs or names
  allowedChannels: [],
  blockedKeywords: [], // extra title keywords, on top of the built-in list
  allowSubscriptionsFeed: false,
  allowRecommendations: false, // YouTube home feed, up next and end screens
  dailyReelLimit: 5,
  dailyLimits: { youtube: 60, reddit: 0, instagram: 0, facebook: 0 }, // minutes a day, 0 = no limit
  quietHours: { from: "", to: "" }, // "HH:MM"; all four sites are blocked in between
  minVideoSeconds: 61, // anything this short or shorter is treated as a Short
};

// Returns true when changing `key` from `oldV` to `newV` would make blocking weaker.
function loosens(key, oldV, newV) {
  const removed = (a, b) => a.some((x) => !b.includes(x));
  switch (key) {
    case "jevKey":
      return Boolean(oldV) && !newV;
    case "jevPaused":
      return false; // pausing is meant to be instant
    case "jevQuestions":
    case "jevRules":
    case "stateTemplate":
      return true; // can't tell whether an edit is stricter, so every edit waits
    case "blockedChannels":
    case "blockedKeywords":
      return removed(oldV, newV);
    case "allowedChannels":
      return removed(newV, oldV);
    case "allowSubscriptionsFeed":
    case "allowRecommendations":
      return !oldV && newV;
    case "dailyReelLimit":
      return newV > oldV;
    case "minVideoSeconds":
      return newV < oldV;
    case "dailyLimits":
      // Removing a limit (0) or raising one loosens; adding or lowering tightens.
      return Object.keys(newV).some((site) => {
        const o = oldV?.[site] ?? 0;
        const n = newV[site] ?? 0;
        return o > 0 && (n === 0 || n > o);
      });
    case "quietHours":
      return Boolean(oldV?.from && oldV?.to); // turning them on is instant; changing or removing waits
    default:
      return true;
  }
}

// Cached video verdicts were made with the old questions, so re-check everything.
const JEV_KEYS = ["jevQuestions", "jevRules", "stateTemplate"];
async function applyChanges(current, changes) {
  const next = { ...current, ...changes };
  const update = { settings: next, pending: null };
  if (JEV_KEYS.some((k) => k in changes)) update.verdicts = {};
  await api.storage.local.set(update);
  return next;
}

export async function getSettings() {
  const { settings = {}, pending = null, appliedPendingOnce } = await api.storage.local.get([
    "settings",
    "pending",
    "appliedPendingOnce",
  ]);
  const current = { ...DEFAULTS, ...settings };
  if (appliedPendingOnce !== APPLY_PENDING_ONCE_ID) {
    await api.storage.local.set({ appliedPendingOnce: APPLY_PENDING_ONCE_ID });
    if (pending) return applyChanges(current, pending.changes);
  }
  if (pending && pending.applyAt <= Date.now()) return applyChanges(current, pending.changes);
  return current;
}

export async function getPending() {
  const { pending = null } = await api.storage.local.get("pending");
  return pending;
}

// Splits `next` into immediate (tightening/neutral) and delayed (loosening) changes.
export async function saveSettings(next) {
  const current = await getSettings();
  const pendingPrev = (await getPending())?.changes ?? {};
  const immediate = {};
  const delayed = { ...pendingPrev };
  for (const key of Object.keys(DEFAULTS)) {
    if (!(key in next)) continue;
    const oldV = current[key];
    const newV = next[key];
    if (JSON.stringify(oldV) === JSON.stringify(newV)) {
      delete delayed[key]; // reverting a queued change cancels it
      continue;
    }
    if (loosens(key, oldV, newV)) delayed[key] = newV;
    else {
      immediate[key] = newV;
      delete delayed[key];
    }
  }
  const settings = { ...current, ...immediate };
  const hasDelayed = Object.keys(delayed).length > 0;
  // Only a new loosening restarts the clock; tightening edits keep the existing countdown.
  const addedLoosening = Object.keys(delayed).some(
    (k) => JSON.stringify(delayed[k]) !== JSON.stringify(pendingPrev[k]),
  );
  const prevApplyAt = (await getPending())?.applyAt;
  const pending = hasDelayed
    ? {
        changes: delayed,
        applyAt: addedLoosening || !prevApplyAt ? Date.now() + LOOSEN_DELAY_MS : prevApplyAt,
      }
    : null;
  await api.storage.local.set({ settings, pending });
  return { settings, pending };
}
