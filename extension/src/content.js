// Runs at document_start on YouTube, Reddit, Instagram and Facebook. Checks every URL
// the page shows (including in-app navigation) and swaps blocked ones for the block page.

import { evaluate, siteOf } from "./rules.js";

const api = globalThis.browser ?? globalThis.chrome;
const site = siteOf(location.hostname);
const root = document.documentElement;
root.dataset.productivo = site;

let lastHref = null;
let pendingVideo = null;

// A video opened straight from outside YouTube (a link in Messages, Slack, Google, a
// pasted URL) skips the video check. Only the video the tab first loaded counts, so
// clicking on to other videos inside YouTube is checked as usual.
const externalVideoId = (() => {
  if (site !== "youtube") return null;
  const entry = evaluate(location.href, { allowSubscriptionsFeed: true });
  if (entry.action !== "classify") return null;
  let from = "";
  try {
    from = document.referrer ? new URL(document.referrer).hostname : "";
  } catch {}
  return /(^|\.)youtube\.com$/.test(from) ? null : entry.videoId;
})();

let blockedAway = false;

function showBlock(reason, fromVerdict) {
  api.runtime.sendMessage({ type: "blockedShown", href: location.href, reason, fromVerdict });
  const target = api.runtime.getURL("blocked.html") +
    `?reason=${encodeURIComponent(reason)}&from=${encodeURIComponent(location.href)}`;
  document.querySelectorAll("video").forEach((v) => v.pause());
  // Going back from the block page must load the previous page fresh. Safari would
  // otherwise restore this page from its back/forward cache with the blocked video
  // still on screen. An unload listener keeps the page out of that cache.
  blockedAway = true;
  window.addEventListener("unload", () => {});
  location.replace(target);
}

// Fallback if Safari restores the page from its cache anyway: reload it so the
// address shown and the content match, and the checks run again.
window.addEventListener("pageshow", (e) => {
  if (e.persisted && blockedAway) location.reload();
});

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
    const external = quick.action === "classify" && quick.videoId === externalVideoId;
    decision = await api.runtime.sendMessage({ type: "evaluate", href, external });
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
