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
  assert.equal(a("https://music.youtube.com/watch?v=abc"), "allow"); // YouTube Music is left alone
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
  assert.equal(a("https://www.instagram.com/stories/nev.iee/"), "allow");
  assert.equal(a("https://www.instagram.com/stories/nev.iee/3712345678901234567/?r=1"), "allow");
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
  assert.equal(hardRules(meta({ lengthSeconds: 45 }), DEFAULTS).verdict, "undecided"); // short videos go to Jev
  assert.equal(hardRules(meta({ category: "Music", title: "Best of 2026 mix" }), DEFAULTS).verdict, "allow");
  assert.equal(hardRules(meta({}), { ...DEFAULTS, blockedChannels: ["uc1"] }).verdict, "block");
  assert.equal(hardRules(meta({ lengthSeconds: 30 }), { ...DEFAULTS, allowedChannels: ["C"] }).verdict, "allow");
  const r = hardRules(meta({ title: "Michael Scott being iconic for 10 minutes" }), DEFAULTS);
  assert.equal(r.verdict, "undecided");
  assert.equal(heuristicVerdict(r.hint).verdict, "block");
  const lecture = hardRules(meta({ title: "MIT 6.006 Lecture 1: Algorithms and Computation" }), DEFAULTS);
  assert.equal(heuristicVerdict(lecture.hint).verdict, "allow");
  assert.equal(heuristicVerdict(hardRules(meta({ title: "The Office S03E12 Full Episode" }), DEFAULTS).hint).verdict, "block");
});

import { evaluateRules, DEFAULT_RULES, parseRules, parseQuestions, DEFAULT_QUESTIONS } from "../extension/src/jev.js";

test("jev rules", () => {
  const tvClip = {
    format: { type: "choice", choice: "tv_or_movie_clip", probabilities: { tv_or_movie_clip: 0.3, youtube_slop: 0.25, talk_or_interview: 0.45 } },
    binge_risk: { type: "score", score: 0.8 },
    learns_something: { type: "noul", noul: 0.6 },
  };
  const r = evaluateRules(tvClip, DEFAULT_RULES);
  assert.equal(r.block, true); // 0.30 + 0.25 >= 0.5
  assert.match(r.hits[0], /format is tv_or_movie_clip or youtube_slop: 55%/);

  const lecture = {
    format: { type: "choice", choice: "lecture_or_tutorial", probabilities: { lecture_or_tutorial: 0.9, youtube_slop: 0.05 } },
    binge_risk: { type: "score", score: 0.3 },
    learns_something: { type: "noul", noul: 0.92 },
  };
  assert.equal(evaluateRules(lecture, DEFAULT_RULES).block, false);
  assert.equal(evaluateRules({ ...lecture, binge_risk: { type: "score", score: 1.5 } }, DEFAULT_RULES).block, true);
  assert.equal(evaluateRules({ ...lecture, learns_something: { type: "noul", noul: 0.2 } }, DEFAULT_RULES).block, true);

  const song = {
    format: { type: "choice", choice: "music", probabilities: { music: 0.8, youtube_slop: 0.1 } },
    binge_risk: { type: "score", score: 1.8 },
    learns_something: { type: "noul", noul: 0.05 },
  };
  const r2 = evaluateRules(song, DEFAULT_RULES);
  assert.equal(r2.block, false); // the music allow rule wins over binge_risk and learns_something
  assert.match(r2.allowedBy, /format is music: 80%/);

  assert.ok(parseRules(DEFAULT_RULES, DEFAULT_QUESTIONS).rules);
  assert.match(parseRules([{ question: "nope", atLeast: 1 }], DEFAULT_QUESTIONS).error, /No question/);
  assert.match(parseRules([{ question: "format", atLeast: 0.5 }], DEFAULT_QUESTIONS).error, /"is" list/);

  // An empty rules box saves as no rules instead of a JSON parse error.
  assert.deepEqual(parseRules("", DEFAULT_QUESTIONS), { rules: [] });
  assert.deepEqual(parseRules("  \n ", DEFAULT_QUESTIONS), { rules: [] });
  assert.equal(evaluateRules(lecture, []).block, false);
  assert.match(parseQuestions("").error, /at least one question/);
});
