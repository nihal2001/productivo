import { test } from "node:test";
import assert from "node:assert/strict";
import { checkTimeRules, inQuietHours } from "../extension/src/limits.js";

const at = (h, m = 0) => new Date(2026, 8, 27, h, m);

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
  assert.match(checkTimeRules("reddit", { quietHours: night }, at(1)).reason, /quiet hours/);
  assert.equal(checkTimeRules("reddit", { quietHours: night }, at(12)).block, false);
});
