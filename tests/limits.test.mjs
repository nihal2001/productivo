import { test } from "node:test";
import assert from "node:assert/strict";
import { checkTimeRules, inQuietHours, remainingSeconds } from "../extension/src/limits.js";

const at = (h, m = 0) => new Date(2026, 8, 27, h, m);
const settings = { dailyLimits: { youtube: 60, reddit: 0 }, quietHours: { from: "", to: "" } };

test("daily limit", () => {
  assert.equal(checkTimeRules("youtube", 59 * 60, settings, at(12)).block, false);
  const r = checkTimeRules("youtube", 60 * 60, settings, at(12));
  assert.equal(r.block, true);
  assert.match(r.reason, /watched 60 minutes of YouTube/);
  assert.equal(checkTimeRules("reddit", 10 * 3600, settings, at(12)).block, false); // 0 = no limit
  assert.equal(remainingSeconds("youtube", 55 * 60, settings), 300);
  assert.equal(remainingSeconds("reddit", 55 * 60, settings), null);
});

test("quiet hours", () => {
  const night = { from: "23:00", to: "07:00" };
  assert.equal(inQuietHours(night, at(23, 30)), true);
  assert.equal(inQuietHours(night, at(3)), true);
  assert.equal(inQuietHours(night, at(7)), false);
  assert.equal(inQuietHours(night, at(15)), false);
  const work = { from: "09:00", to: "17:00" };
  assert.equal(inQuietHours(work, at(9)), true);
  assert.equal(inQuietHours(work, at(17)), false);
  assert.equal(inQuietHours({ from: "", to: "" }, at(3)), false);
  assert.match(checkTimeRules("reddit", 0, { ...settings, quietHours: night }, at(1)).reason, /quiet hours/);
});
