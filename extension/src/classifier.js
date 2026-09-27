// Decides whether a YouTube video is allowed. Hard rules run first; anything they
// don't settle goes to Claude when an API key is configured, else the heuristics decide.

import Anthropic from "@anthropic-ai/sdk";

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

// Returns a final verdict, or { verdict: "undecided", hint } for the LLM to settle.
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

const SYSTEM_PROMPT = `You are the gatekeeper in a focus tool that decides whether one YouTube video may play for its owner.

The owner wants to keep watching long-form, substantive content: lectures, tutorials, explainers, technical talks, documentaries, in-depth analysis, interviews and podcasts about real topics, news reporting, and music for listening. They want to stop binge content: TV show and movie clips or compilations ("best moments", "funniest scenes", a sitcom scene uploaded on its own), short-form clips that are Shorts in all but name, reaction videos, prank and challenge videos, drama and gossip, meme and TikTok compilations, and highlight montages built for endless watching.

Judge what the video is, not whether it is popular. A short news clip or quick how-to that someone might send for information is fine. An official channel for a TV show uploading scenes is not. When the signals are mixed, weigh whether watching it would most likely lead to learning something or to another clip of the same thing.

Give a verdict of "allow" or "block" and a reason of one short sentence addressed to the owner.`;

const VERDICT_SCHEMA = {
  type: "object",
  properties: {
    verdict: { type: "string", enum: ["allow", "block"] },
    reason: { type: "string" },
  },
  required: ["verdict", "reason"],
  additionalProperties: false,
};

function fmtDuration(s) {
  if (!s) return "unknown";
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return (h ? `${h}h ` : "") + `${m}m ${sec}s`;
}

export async function askClaude(meta, hint, settings) {
  const client = new Anthropic({
    apiKey: settings.apiKey,
    dangerouslyAllowBrowser: true, // the key is the owner's own, stored locally in the extension
    timeout: 20_000,
    maxRetries: 1,
  });
  const system = settings.policyNotes.trim()
    ? `${SYSTEM_PROMPT}\n\nThe owner's own additions to this policy:\n${settings.policyNotes.trim()}`
    : SYSTEM_PROMPT;
  const details = [
    `Title: ${meta.title}`,
    `Channel: ${meta.channel}`,
    `Duration: ${fmtDuration(meta.lengthSeconds)}${meta.isLive ? " (live stream)" : ""}`,
    `Category: ${meta.category || "unknown"}`,
    `Tags: ${meta.keywords.join(", ") || "none"}`,
    hint ? `Note: ${hint}` : null,
    `Description:\n${meta.description || "(none)"}`,
  ]
    .filter(Boolean)
    .join("\n");

  const response = await client.messages.create({
    model: settings.model || "claude-opus-5",
    max_tokens: 4096,
    output_config: { effort: "low", format: { type: "json_schema", schema: VERDICT_SCHEMA } },
    system,
    messages: [{ role: "user", content: details }],
  });
  if (response.stop_reason !== "end_turn") throw new Error(`Unexpected stop_reason ${response.stop_reason}`);
  const text = response.content.find((b) => b.type === "text")?.text;
  const parsed = JSON.parse(text);
  return { verdict: parsed.verdict, reason: parsed.reason, source: "claude" };
}

// Used when Claude is off or unreachable.
export function heuristicVerdict(hint) {
  return hint
    ? { verdict: "block", reason: "This looks like a TV or clip compilation.", source: "heuristic" }
    : { verdict: "allow", reason: "No short-form or compilation signals found.", source: "heuristic" };
}
