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
  lastHref = href;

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
  if (href !== location.href) return; // user moved on while we waited

  if (decision?.action === "block") {
    holdPlayer(false);
    showBlock(decision.reason, quick.action === "classify");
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
