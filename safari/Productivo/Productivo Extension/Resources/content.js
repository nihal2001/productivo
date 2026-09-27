(() => {
  // extension/src/rules.js
  function siteOf(host) {
    host = host.replace(/^(www|m|old|new)\./, "");
    if (host === "youtube.com" || host.endsWith(".youtube.com")) return "youtube";
    if (host === "reddit.com" || host.endsWith(".reddit.com")) return "reddit";
    if (host === "instagram.com" || host.endsWith(".instagram.com")) return "instagram";
    if (host === "facebook.com" || host.endsWith(".facebook.com")) return "facebook";
    return null;
  }
  var allow = { action: "allow" };
  var block = (reason) => ({ action: "block", reason });
  function evaluate(href, settings) {
    const url = new URL(href);
    const site2 = siteOf(url.hostname);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    switch (site2) {
      case "youtube":
        return youtube(url, path, settings);
      case "reddit":
        return reddit(path);
      case "instagram":
        return instagram(path);
      case "facebook":
        return facebook(url, path);
      default:
        return allow;
    }
  }
  function youtube(url, path, settings) {
    if (/(^|\/)shorts(\/|$)/.test(path)) return block("YouTube Shorts are blocked.");
    if (/^\/(feed\/(trending|explore|storefront)|gaming|hashtag)(\/|$)/.test(path)) {
      return block("YouTube's trending and explore feeds are blocked.");
    }
    if (path === "/feed/subscriptions" && !settings.allowSubscriptionsFeed) {
      return block("The subscriptions feed is blocked. Search for what you came for.");
    }
    if (path === "/watch") {
      const videoId = url.searchParams.get("v");
      return videoId ? { action: "classify", videoId } : allow;
    }
    return allow;
  }
  function reddit(path) {
    const ok = [
      /^\/r\/[^/]+\/comments\//,
      /^\/r\/[^/]+\/s\//,
      // share links, which redirect to a post
      /^\/comments\//,
      /^\/(u|user)\/[^/]+\/comments\//,
      /^\/gallery\//,
      /^\/media$/,
      /^\/r\/[^/]+\/wiki(\/|$)/,
      /^\/search(\/|$)/,
      /^\/r\/[^/]+\/search(\/|$)/,
      /^\/(message|chat|settings|login|register|account|notifications|submit|prefs)(\/|$)/,
      /^\/r\/[^/]+\/submit(\/|$)/
    ];
    if (ok.some((re) => re.test(path))) return allow;
    return block("Reddit feeds are blocked. Direct links to a post still open.");
  }
  function instagram(path) {
    const reel = path.match(/^\/(?:[^/]+\/)?reels?\/([^/]+)/);
    if (reel) return { action: "reel", reelId: "ig:" + reel[1] };
    if (path === "/reels") return block("The Instagram Reels feed is blocked.");
    if (path === "/") return block("The Instagram feed is blocked. Direct links and DMs still open.");
    if (/^\/explore(\/|$)/.test(path)) return block("Instagram Explore is blocked.");
    if (/^\/stories(\/|$)/.test(path)) return block("Instagram Stories are blocked.");
    return allow;
  }
  function facebook(url, path) {
    const reel = path.match(/^\/reels?\/(\d+)/);
    if (reel) return { action: "reel", reelId: "fb:" + reel[1] };
    if (path === "/" || path === "/home.php" || path === "/feed") {
      return block("The Facebook News Feed is blocked. Direct links, Messenger and notifications still open.");
    }
    if (/^\/reels?$/.test(path)) return block("The Facebook Reels feed is blocked.");
    if (/^\/watch$/.test(path) && !url.searchParams.get("v")) return block("Facebook Watch is blocked.");
    if (/^\/stories(\/|$)/.test(path)) return block("Facebook Stories are blocked.");
    if (/^\/groups\/(feed|discover)(\/|$)/.test(path)) return block("The Facebook groups feed is blocked.");
    return allow;
  }

  // extension/src/content.js
  var api = globalThis.browser ?? globalThis.chrome;
  var site = siteOf(location.hostname);
  var root = document.documentElement;
  root.dataset.productivo = site;
  var lastHref = null;
  var pendingVideo = null;
  function showBlock(reason, fromVerdict) {
    api.runtime.sendMessage({ type: "blockedShown", href: location.href, reason, fromVerdict });
    const target = api.runtime.getURL("blocked.html") + `?reason=${encodeURIComponent(reason)}&from=${encodeURIComponent(location.href)}`;
    location.replace(target);
  }
  var pauseTimer = null;
  function holdPlayer(on) {
    root.classList.toggle("pv-pending", on);
    clearInterval(pauseTimer);
    if (on) {
      const pauseAll = () => document.querySelectorAll("video").forEach((v) => {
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
  async function check() {
    const href = location.href;
    if (href === lastHref) return;
    lastHref = href;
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
    if (href !== location.href) return;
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
})();
