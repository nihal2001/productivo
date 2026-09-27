// Decides whether a YouTube video is allowed. Hard rules run first; anything they
// don't settle goes to Jev. The title heuristics only decide when Jev can't be reached.

import { callJev, evaluateRules, fillTemplate } from "./jev.js";

const COMPILATION_PATTERNS = [
  /\bcompilations?\b/i,
  /\bbest (moments|scenes|bits|of)\b/i,
  /\bfunniest (moments|scenes|bits)\b/i,
  /\b(top|all) \d+ (moments|scenes)\b/i,
  /\bfull (episode|season)s?\b/i,
  /\bs\d{1,2}\s?e\d{1,2}\b/i,
  /\bseason \d+ episode \d+\b/i,
  /\bbloopers?\b/i,
  /\bgag reel\b/i,
  /\bscene\b.*\|/i, // "Michael's Dinner Party Scene | The Office"
  /#shorts\b/i,
  /\bfor \d+ (minutes|hours)( straight)?\b/i, // "Michael Scott being iconic for 10 minutes"
  /\bbeing (iconic|chaotic|savage|hilarious)\b/i,
  /\b(memes?|tiktoks?) (compilation|dump)\b/i,
  /\btry not to laugh\b/i,
];

export async function fetchVideoMeta(videoId) {
  try {
    const res = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=en`, {
      credentials: "omit",
      signal: AbortSignal.timeout(6000),
    });
    const html = await res.text();
    const m = html.match(/ytInitialPlayerResponse\s*=\s*(\{.+?\});\s*(?:var |<\/script>)/s);
    if (m) {
      const data = JSON.parse(m[1]);
      const d = data.videoDetails ?? {};
      const mf = data.microformat?.playerMicroformatRenderer ?? {};
      return {
        videoId,
        title: d.title ?? "",
        channel: d.author ?? "",
        channelId: d.channelId ?? "",
        lengthSeconds: Number(d.lengthSeconds ?? 0),
        isLive: Boolean(d.isLiveContent),
        keywords: (d.keywords ?? []).slice(0, 25),
        description: (d.shortDescription ?? "").slice(0, 1500),
        category: mf.category ?? "",
      };
    }
  } catch (e) {
    console.warn("[productivo] watch page fetch failed", e);
  }
  // Fallback: oEmbed has title and channel but no duration.
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent("https://www.youtube.com/watch?v=" + videoId)}`,
      { signal: AbortSignal.timeout(4000) },
    );
    const o = await res.json();
    return { videoId, title: o.title ?? "", channel: o.author_name ?? "", channelId: "", lengthSeconds: 0, isLive: false, keywords: [], description: "", category: "" };
  } catch {
    return null;
  }
}

function listed(list, meta) {
  const keys = [meta.channelId, meta.channel].filter(Boolean).map((s) => s.toLowerCase());
  return list.some((c) => keys.includes(String(c).toLowerCase().trim()));
}

// Returns a final verdict, or { verdict: "undecided", hint } for Jev to settle.
export function hardRules(meta, settings) {
  if (listed(settings.allowedChannels, meta)) return { verdict: "allow", reason: "Channel is on your allow list.", source: "rule" };
  if (listed(settings.blockedChannels, meta)) return { verdict: "block", reason: `"${meta.channel}" is on your blocked channel list.`, source: "rule" };
  if (meta.lengthSeconds > 0 && meta.lengthSeconds < settings.minVideoSeconds && !meta.isLive) {
    return { verdict: "block", reason: `This video is ${meta.lengthSeconds}s long. Short-form videos are blocked.`, source: "rule" };
  }
  const text = `${meta.title}\n${meta.keywords.join(" ")}`;
  const extra = settings.blockedKeywords.filter(Boolean).map((k) => k.toLowerCase());
  const hitExtra = extra.find((k) => text.toLowerCase().includes(k));
  if (hitExtra) return { verdict: "block", reason: `Title matches your blocked keyword "${hitExtra}".`, source: "rule" };
  const hit = COMPILATION_PATTERNS.find((re) => re.test(meta.title));
  return { verdict: "undecided", hint: hit ? `Title matches compilation pattern ${hit}` : null };
}

export async function askJev(meta, settings) {
  const state = fillTemplate(settings.stateTemplate, meta);
  const { response } = await callJev({ key: settings.jevKey, state, questions: settings.jevQuestions });
  const { block, hits } = evaluateRules(response.answers, settings.jevRules);
  return {
    verdict: block ? "block" : "allow",
    reason: block ? `Jev: ${hits.join("; ")}` : "Jev: no block rule matched.",
    source: "jev",
    answers: response.answers,
  };
}

// Used when Jev has no key or can't be reached.
export function heuristicVerdict(hint) {
  return hint
    ? { verdict: "block", reason: "This looks like a TV or clip compilation.", source: "heuristic" }
    : { verdict: "allow", reason: "No short-form or compilation signals found.", source: "heuristic" };
}
