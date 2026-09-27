// Settings with a cooling-off period: changes that make the blocker stricter apply
// immediately, changes that loosen it wait LOOSEN_DELAY_MS before taking effect.

import { DEFAULT_QUESTIONS, DEFAULT_RULES, DEFAULT_TEMPLATE } from "./jev.js";

const api = globalThis.browser ?? globalThis.chrome;

export const LOOSEN_DELAY_MS = 24 * 60 * 60 * 1000;

export const DEFAULTS = {
  jevKey: "",
  jevQuestions: DEFAULT_QUESTIONS,
  jevRules: DEFAULT_RULES,
  stateTemplate: DEFAULT_TEMPLATE,
  blockedChannels: [], // channel IDs or names
  allowedChannels: [],
  blockedKeywords: [], // extra title keywords, on top of the built-in list
  allowSubscriptionsFeed: false,
  allowRecommendations: false, // YouTube home feed, up next and end screens
  dailyReelLimit: 5,
  minVideoSeconds: 61, // anything this short or shorter is treated as a Short
};

// Returns true when changing `key` from `oldV` to `newV` would make blocking weaker.
function loosens(key, oldV, newV) {
  const removed = (a, b) => a.some((x) => !b.includes(x));
  switch (key) {
    case "jevKey":
      return Boolean(oldV) && !newV;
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
    default:
      return true;
  }
}

export async function getSettings() {
  const { settings = {}, pending = null } = await api.storage.local.get(["settings", "pending"]);
  let current = { ...DEFAULTS, ...settings };
  if (pending && pending.applyAt <= Date.now()) {
    current = { ...current, ...pending.changes };
    await api.storage.local.set({ settings: current, pending: null });
    return current;
  }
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
