import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../extension/src/rules.js";
import { hardRules, heuristicVerdict } from "../extension/src/classifier.js";
import { DEFAULTS } from "../extension/src/settings.js";

const a = (url, s = DEFAULTS) => evaluate(url, s).action;

test("youtube", () => {
  assert.equal(a("https://www.youtube.com/shorts/abc123"), "block");
  assert.equal(a("https://www.youtube.com/@mkbhd/shorts"), "block");
  assert.equal(a("https://www.youtube.com/feed/trending"), "block");
  assert.equal(a("https://www.youtube.com/feed/subscriptions"), "block");
  assert.equal(a("https://www.youtube.com/feed/subscriptions", { ...DEFAULTS, allowSubscriptionsFeed: true }), "allow");
  assert.equal(a("https://www.youtube.com/"), "allow");
  assert.equal(a("https://www.youtube.com/results?search_query=x"), "allow");
  assert.deepEqual(evaluate("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3", DEFAULTS), { action: "classify", videoId: "dQw4w9WgXcQ" });
  assert.equal(a("https://m.youtube.com/shorts/x"), "block");
});

test("reddit", () => {
  assert.equal(a("https://www.reddit.com/"), "block");
  assert.equal(a("https://www.reddit.com/r/all/"), "block");
  assert.equal(a("https://www.reddit.com/r/programming/"), "block");
  assert.equal(a("https://www.reddit.com/r/programming/comments/abc/some_title/"), "allow");
  assert.equal(a("https://old.reddit.com/r/programming/comments/abc/"), "allow");
  assert.equal(a("https://www.reddit.com/r/programming/s/XyZ"), "allow");
  assert.equal(a("https://www.reddit.com/search/?q=keyboards"), "allow");
});

test("instagram", () => {
  assert.equal(a("https://www.instagram.com/"), "block");
  assert.equal(a("https://www.instagram.com/explore/"), "block");
  assert.equal(a("https://www.instagram.com/reels/"), "block");
  assert.equal(a("https://www.instagram.com/p/Cxyz/"), "allow");
  assert.equal(a("https://www.instagram.com/direct/inbox/"), "allow");
  assert.deepEqual(evaluate("https://www.instagram.com/reel/Cabc/?igsh=1", DEFAULTS), { action: "reel", reelId: "ig:Cabc" });
});

test("facebook", () => {
  assert.equal(a("https://www.facebook.com/"), "block");
  assert.equal(a("https://www.facebook.com/watch/"), "block");
  assert.equal(a("https://www.facebook.com/watch/?v=123"), "allow");
  assert.equal(a("https://www.facebook.com/someone/posts/pfbid0abc"), "allow");
  assert.equal(a("https://www.facebook.com/messages/t/123"), "allow");
  assert.equal(a("https://www.facebook.com/reel/98765"), "reel");
});

const meta = (o) => ({ videoId: "x", title: "", channel: "C", channelId: "UC1", lengthSeconds: 900, isLive: false, keywords: [], description: "", category: "", ...o });

test("video hard rules", () => {
  assert.equal(hardRules(meta({ lengthSeconds: 45 }), DEFAULTS).verdict, "block");
  assert.equal(hardRules(meta({}), { ...DEFAULTS, blockedChannels: ["uc1"] }).verdict, "block");
  assert.equal(hardRules(meta({ lengthSeconds: 30 }), { ...DEFAULTS, allowedChannels: ["C"] }).verdict, "allow");
  const r = hardRules(meta({ title: "Michael Scott being iconic for 10 minutes" }), DEFAULTS);
  assert.equal(r.verdict, "undecided");
  assert.equal(heuristicVerdict(r.hint).verdict, "block");
  const lecture = hardRules(meta({ title: "MIT 6.006 Lecture 1: Algorithms and Computation" }), DEFAULTS);
  assert.equal(heuristicVerdict(lecture.hint).verdict, "allow");
  assert.equal(heuristicVerdict(hardRules(meta({ title: "The Office S03E12 Full Episode" }), DEFAULTS).hint).verdict, "block");
});
