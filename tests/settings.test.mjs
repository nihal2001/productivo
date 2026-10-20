import { test } from "node:test";
import assert from "node:assert/strict";

const data = {};
globalThis.chrome = {
  storage: {
    local: {
      get: async (keys) => Object.fromEntries([keys].flat().filter((k) => k in data).map((k) => [k, structuredClone(data[k])])),
      set: async (o) => Object.assign(data, structuredClone(o)),
    },
  },
};
const { getSettings, saveSettings } = await import("../extension/src/settings.js");

test("queued changes from before the update apply once, immediately", async () => {
  data.settings = { allowRecommendations: false };
  data.pending = { changes: { allowRecommendations: true, allowSubscriptionsFeed: true, jevQuestions: { x: { type: "noul" } } }, applyAt: Date.now() + 86_400_000 };
  data.verdicts = { abc: { verdict: "allow" } };
  const s = await getSettings();
  assert.equal(s.allowRecommendations, true);
  assert.equal(s.allowSubscriptionsFeed, true);
  assert.equal(data.pending, null);
  assert.deepEqual(data.verdicts, {}); // new questions → re-check videos

  // Later loosening still waits 24 hours.
  const { pending } = await saveSettings({ dailyReelLimit: 50 });
  assert.ok(pending.applyAt > Date.now() + 86_000_000);
  assert.equal((await getSettings()).dailyReelLimit, 5);
});

test("pausing and resuming Jev is immediate", async () => {
  let r = await saveSettings({ jevPaused: true });
  assert.equal(r.settings.jevPaused, true);
  r = await saveSettings({ jevPaused: false });
  assert.equal(r.settings.jevPaused, false);
});

test("quiet hours: turning on is instant, removing waits", async () => {
  data.pending = null;
  let r = await saveSettings({ quietHours: { from: "23:00", to: "07:00" } });
  assert.equal(r.settings.quietHours.from, "23:00");
  r = await saveSettings({ quietHours: { from: "", to: "" } });
  assert.equal(r.settings.quietHours.from, "23:00");
  assert.ok(r.pending.changes.quietHours);
});

test("music allow rule is added to saved rules once", async () => {
  data.migratedMusicRule = undefined;
  data.pending = null;
  data.settings = { ...data.settings, jevRules: [{ question: "binge_risk", atLeast: 1.4 }] };
  const s = await getSettings();
  assert.deepEqual(s.jevRules[0], { question: "format", is: ["music"], atLeast: 0.5, allow: true });
  assert.equal(s.jevRules.length, 2);
  const again = await getSettings();
  assert.equal(again.jevRules.length, 2);
});
