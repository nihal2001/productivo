// URL policy shared by the content script and the background worker.
// evaluate() returns one of:
//   { action: "allow" }
//   { action: "block", reason }
//   { action: "classify", videoId }       YouTube watch page, needs a verdict
//   { action: "reel", reelId }            a single reel, subject to the one-per-tab rule

export function siteOf(host) {
  host = host.replace(/^(www|m|old|new)\./, "");
  if (host === "music.youtube.com") return null; // YouTube Music is left alone
  if (host === "youtube.com" || host.endsWith(".youtube.com")) return "youtube";
  if (host === "reddit.com" || host.endsWith(".reddit.com")) return "reddit";
  if (host === "instagram.com" || host.endsWith(".instagram.com")) return "instagram";
  if (host === "facebook.com" || host.endsWith(".facebook.com")) return "facebook";
  return null;
}

const allow = { action: "allow" };
const block = (reason) => ({ action: "block", reason });

export function evaluate(href, settings) {
  const url = new URL(href);
  const site = siteOf(url.hostname);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  switch (site) {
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

// Reddit: only direct links to a single post (plus search, messages and account pages).
function reddit(path) {
  const ok = [
    /^\/r\/[^/]+\/comments\//,
    /^\/r\/[^/]+\/s\//, // share links, which redirect to a post
    /^\/comments\//,
    /^\/(u|user)\/[^/]+\/comments\//,
    /^\/gallery\//,
    /^\/media$/,
    /^\/r\/[^/]+\/wiki(\/|$)/,
    /^\/search(\/|$)/,
    /^\/r\/[^/]+\/search(\/|$)/,
    /^\/(message|chat|settings|login|register|account|notifications|submit|prefs)(\/|$)/,
    /^\/r\/[^/]+\/submit(\/|$)/,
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
  // Posts (/p/), stories, DMs (/direct/), account pages and profiles are allowed.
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
