import { evaluate, siteOf } from "./rules.js";
import { getSettings, getPending, saveSettings } from "./settings.js";
import { fetchVideoMeta, hardRules, askJev, heuristicVerdict } from "./classifier.js";
import { checkTimeRules, remainingSeconds } from "./limits.js";

const api = globalThis.browser ?? globalThis.chrome;
const session = api.storage.session ?? api.storage.local;
const MAX_CACHED_VERDICTS = 3000;

const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, local time

// ---------- stats ----------

async function bumpStats(mutate) {
  const { stats = {} } = await api.storage.local.get("stats");
  const day = today();
  stats[day] ??= { blocked: {}, videosAllowed: 0, videosBlocked: 0, reels: 0, log: [] };
  stats[day].time ??= {}; // seconds used per site
  mutate(stats[day]);
  stats[day].log = stats[day].log.slice(-100);
  for (const d of Object.keys(stats).sort().slice(0, -14)) delete stats[d]; // keep two weeks
  await api.storage.local.set({ stats });
}

function logEntry(entry) {
  return (s) => s.log.push({ t: Date.now(), ...entry });
}

// ---------- YouTube verdicts ----------

const inflight = new Map();

async function classifyVideo(videoId) {
  const { verdicts = {} } = await api.storage.local.get("verdicts");
  if (verdicts[videoId]) return verdicts[videoId];
  if (!inflight.has(videoId)) {
    inflight.set(videoId, decide(videoId).finally(() => inflight.delete(videoId)));
  }
  return inflight.get(videoId);
}

async function decide(videoId) {
  const settings = await getSettings();
  const meta = await fetchVideoMeta(videoId);
  if (!meta) {
    // Can't see what it is. Allow rather than break every link, but don't cache it.
    return { verdict: "allow", reason: "Couldn't load video details.", source: "error" };
  }
  let result = hardRules(meta, settings);
  let cacheable = true;
  if (result.verdict === "undecided") {
    const hint = result.hint;
    if (settings.jevKey && !settings.jevPaused) {
      try {
        result = await askJev(meta, settings);
      } catch (e) {
        console.warn("[productivo] Jev call failed, using title heuristics", e);
        result = heuristicVerdict(hint);
        cacheable = false; // retry with Jev next time
      }
    } else {
      result = heuristicVerdict(hint);
      if (settings.jevPaused) cacheable = false; // let Jev decide once it's resumed
    }
  }
  const verdict = {
    ...result,
    title: meta.title,
    channel: meta.channel,
    channelId: meta.channelId,
    decidedAt: Date.now(),
  };
  if (cacheable) {
    const { verdicts = {} } = await api.storage.local.get("verdicts");
    verdicts[videoId] = verdict;
    const ids = Object.keys(verdicts);
    if (ids.length > MAX_CACHED_VERDICTS) {
      ids.sort((a, b) => verdicts[a].decidedAt - verdicts[b].decidedAt);
      for (const id of ids.slice(0, ids.length - MAX_CACHED_VERDICTS)) delete verdicts[id];
    }
    await api.storage.local.set({ verdicts });
  }
  await bumpStats((s) => {
    if (verdict.verdict === "allow") s.videosAllowed++;
    else s.videosBlocked++;
    logEntry({ site: "youtube", what: meta.title, verdict: verdict.verdict, reason: verdict.reason, source: verdict.source })(s);
  });
  return verdict;
}

// ---------- reels: one per tab, capped per day ----------

async function checkReel(tabId, reelId, settings) {
  const key = `reel:${tabId}`;
  const { [key]: seen } = await session.get(key);
  if (seen === reelId) return { action: "allow" };
  if (seen) return { action: "block", reason: "One reel per link. Scrolling to the next one is blocked." };
  const { stats = {} } = await api.storage.local.get("stats");
  const used = stats[today()]?.reels ?? 0;
  if (used >= settings.dailyReelLimit) {
    return { action: "block", reason: `You've opened ${used} reels today, which is your daily limit.` };
  }
  await session.set({ [key]: reelId });
  await bumpStats((s) => s.reels++);
  return { action: "allow" };
}

api.tabs.onRemoved.addListener((tabId) => session.remove(`reel:${tabId}`));

// ---------- time tracking ----------

async function usedToday(site) {
  const { stats = {} } = await api.storage.local.get("stats");
  return stats[today()]?.time?.[site] ?? 0;
}

// Several tabs of the same site can tick at once; count wall-clock time only once.
const lastTick = new Map();

async function tick(site, seconds) {
  const now = Date.now();
  const since = (now - (lastTick.get(site) ?? 0)) / 1000;
  const add = Math.max(0, Math.min(seconds, since));
  lastTick.set(site, now);
  let used = 0;
  await bumpStats((s) => {
    s.time[site] = (s.time[site] ?? 0) + add;
    used = s.time[site];
  });
  const settings = await getSettings();
  const rule = checkTimeRules(site, used, settings);
  return { ...rule, remaining: remainingSeconds(site, used, settings) };
}

// ---------- messages ----------

async function handle(msg, sender) {
  switch (msg.type) {
    case "evaluate": {
      const settings = await getSettings();
      const site = siteOf(new URL(msg.href).hostname);
      const timeRule = checkTimeRules(site, await usedToday(site), settings);
      if (timeRule.block) return { action: "block", reason: timeRule.reason, timeRule: true };
      const decision = evaluate(msg.href, settings);
      if (decision.action === "classify") {
        const v = await classifyVideo(decision.videoId);
        return v.verdict === "block"
          ? { action: "block", reason: v.reason, title: v.title }
          : { action: "allow" };
      }
      if (decision.action === "reel") return checkReel(sender.tab?.id ?? -1, decision.reelId, settings);
      return decision;
    }
    case "blockedShown": {
      const site = siteOf(new URL(msg.href).hostname) ?? "other";
      await bumpStats((s) => {
        s.blocked[site] = (s.blocked[site] ?? 0) + 1;
        if (site !== "youtube" || !msg.fromVerdict) logEntry({ site, what: msg.href, verdict: "block", reason: msg.reason })(s);
      });
      return true;
    }
    case "getState": {
      const [settings, pending, { stats = {} }] = await Promise.all([
        getSettings(),
        getPending(),
        api.storage.local.get("stats"),
      ]);
      return { settings, pending, stats, today: today() };
    }
    case "tick":
      return tick(msg.site, msg.seconds);
    case "saveSettings":
      return saveSettings(msg.settings);
    case "videoMeta":
      return fetchVideoMeta(msg.videoId);
    case "videoInfo": {
      const { verdicts = {} } = await api.storage.local.get("verdicts");
      return verdicts[msg.videoId] ?? null;
    }
    case "blockChannel": {
      const settings = await getSettings();
      if (!settings.blockedChannels.includes(msg.channelId)) {
        await saveSettings({ blockedChannels: [...settings.blockedChannels, msg.channelId] });
      }
      // Drop cached "allow" verdicts for this channel so they get re-checked.
      const { verdicts = {} } = await api.storage.local.get("verdicts");
      for (const [id, v] of Object.entries(verdicts)) if (v.channelId === msg.channelId) delete verdicts[id];
      await api.storage.local.set({ verdicts });
      return true;
    }
    case "clearVerdicts":
      await api.storage.local.set({ verdicts: {} });
      return true;
  }
}

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  handle(msg, sender).then(sendResponse, (e) => {
    console.error("[productivo]", e);
    sendResponse({ action: "allow", error: String(e) });
  });
  return true; // async response
});
