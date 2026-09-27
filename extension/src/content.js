// Runs at document_start on YouTube, Reddit, Instagram and Facebook. Checks every URL
// the page shows (including in-app navigation) and swaps blocked ones for the block page.

import { evaluate, siteOf } from "./rules.js";

const api = globalThis.browser ?? globalThis.chrome;
const site = siteOf(location.hostname);
const root = document.documentElement;
root.dataset.productivo = site;

let lastHref = null;
let pendingVideo = null;

function showBlock(reason, fromVerdict) {
  api.runtime.sendMessage({ type: "blockedShown", href: location.href, reason, fromVerdict });
  const target = api.runtime.getURL("blocked.html") +
    `?reason=${encodeURIComponent(reason)}&from=${encodeURIComponent(location.href)}`;
  location.replace(target);
}

// ---------- YouTube: hold the player until the video has a verdict ----------

let pauseTimer = null;

function holdPlayer(on) {
  root.classList.toggle("pv-pending", on);
  clearInterval(pauseTimer);
  if (on) {
    const pauseAll = () =>
      document.querySelectorAll("video").forEach((v) => {
        if (!v.paused) v.pause();
      });
    pauseAll();
    pauseTimer = setInterval(pauseAll, 150);
  }
}

function turnOffAutoplay() {
  const toggle = document.querySelector('.ytp-autonav-toggle-button[aria-checked="true"]');
  toggle?.click();
}

// ---------- navigation check ----------

async function check() {
  const href = location.href;
  if (href === lastHref) return;
  const sameVideo = pendingVideo && evaluate(href, { allowSubscriptionsFeed: true }).videoId === pendingVideo;
  lastHref = href;
  if (sameVideo) return; // same video with a rewritten URL; the check in flight covers it

  // Rules that don't depend on settings block right away, before the page renders.
  const quick = evaluate(href, { allowSubscriptionsFeed: true });
  if (quick.action === "block") {
    showBlock(quick.reason, false);
    return;
  }
  if (quick.action === "classify") {
    pendingVideo = quick.videoId;
    holdPlayer(true);
  } else {
    pendingVideo = null;
    holdPlayer(false);
  }

  let decision;
  try {
    decision = await api.runtime.sendMessage({ type: "evaluate", href });
  } catch (e) {
    decision = { action: "allow" };
  }
  // Ignore the answer only if the user moved to a different page. YouTube often
  // rewrites the URL of the same video (adding &t=, &pp=), which shouldn't restart the check.
  const now = evaluate(location.href, { allowSubscriptionsFeed: true });
  const samePage = quick.action === "classify" ? now.videoId === quick.videoId : href === location.href;
  if (!samePage) return;

  if (decision?.action === "block") {
    holdPlayer(false);
    showBlock(decision.reason, quick.action === "classify" && !decision.timeRule);
    return;
  }
  if (quick.action === "classify" && pendingVideo === quick.videoId) {
    holdPlayer(false);
    turnOffAutoplay();
  }
}

check();
setInterval(check, 250);

// ---------- time tracking ----------
// YouTube counts only while a video is playing in a visible tab; the other sites count
// while the tab is visible and focused. The background enforces the daily limits.

const TICK_SECONDS = 5;
let warned = false;

function isCounting() {
  if (document.visibilityState !== "visible") return false;
  if (site === "youtube") {
    return !root.classList.contains("pv-pending") && [...document.querySelectorAll("video")].some((v) => !v.paused && !v.ended);
  }
  return document.hasFocus();
}

function showToast(text) {
  const toast = document.createElement("div");
  toast.id = "pv-toast";
  toast.textContent = text;
  document.documentElement.append(toast);
  setTimeout(() => toast.remove(), 8000);
}

setInterval(async () => {
  if (!isCounting()) return;
  let res;
  try {
    res = await api.runtime.sendMessage({ type: "tick", site, seconds: TICK_SECONDS });
  } catch {
    return;
  }
  if (res?.block) {
    document.querySelectorAll("video").forEach((v) => v.pause());
    showBlock(res.reason, false);
    return;
  }
  if (res?.remaining != null && res.remaining <= 300 && !warned) {
    warned = true;
    showToast(`${Math.ceil(res.remaining / 60)} minutes left for today.`);
  }
}, TICK_SECONDS * 1000);
window.addEventListener("popstate", check);
document.addEventListener("yt-navigate-start", check);
document.addEventListener("yt-navigate-finish", () => {
  check();
  setTimeout(turnOffAutoplay, 1500);
});

if (site === "youtube") {
  // "Allow YouTube recommendations" unhides the home feed, up next and end screens (see hide.css).
  const applySettings = async () => {
    try {
      const { settings } = await api.runtime.sendMessage({ type: "getState" });
      if (settings.allowRecommendations) root.dataset.pvRecs = "";
      else delete root.dataset.pvRecs;
    } catch {}
  };
  applySettings();
  api.storage.onChanged.addListener((changes) => {
    if (changes.settings || changes.pending) applySettings();
  });

  // A note on the YouTube home page, where the feed is hidden.
  const addNote = () => {
    if (location.pathname !== "/" || document.getElementById("pv-home-note")) return;
    const browse = document.querySelector('ytd-browse[page-subtype="home"]');
    if (!browse) return;
    const note = document.createElement("div");
    note.id = "pv-home-note";
    note.textContent = "Recommendations are hidden. Search for what you came to watch.";
    browse.prepend(note);
  };
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      addNote();
    });
  }).observe(document, { childList: true, subtree: true });
}
