// TypeSafe Jev: the video classifier. Holds the default questions and block rules,
// the API call, the rule evaluation, and the answer rendering used by the popup and settings.

const ENDPOINT = "https://api.typesafe.ai/v1/systemone";
const MODEL = "jev-latest";

export const DEFAULT_TEMPLATE = "[Title]. Posted by [Creator]";

export const DEFAULT_QUESTIONS = {
  format: {
    type: "choice",
    instructions: "What kind of YouTube video is this?",
    criteria: {
      lecture_or_tutorial: "Teaches a skill or subject in depth",
      explainer_or_documentary: "Explains a topic, event or idea",
      talk_or_interview: "Conference talk, podcast or interview on a real topic",
      news: "News reporting or analysis",
      music: "A song, album or mix for listening",
      tv_or_movie_clip: "Scenes, clips or compilations from a TV show or film",
      youtube_slop: "Reactions, pranks, challenges, gossip, memes, skits or drama",
    },
  },
  binge_risk: {
    type: "score",
    instructions: "How likely is this video to lead to watching another one just like it?",
    criteria: ["Self-contained, one and done", "Might lead to one more", "Made for endless watching"],
  },
  learns_something: {
    type: "noul",
    instructions: "Would watching this most likely teach the viewer something substantive?",
    criteria: { true: "Substantive information or skill", false: "Mainly entertainment" },
  },
  "The Creator": {
    type: "noul",
    instructions: "Is this creator known for making informative or educational content",
    criteria: { true: "Informative and thought provoking", false: "Mainly slop" },
  },
};

// A video is blocked when any rule matches, unless a rule marked "allow": true matches first.
//   choice: "is" lists options; their probabilities are added up.
//   score:  compares the score.
//   noul:   compares the probability of true.
export const MUSIC_ALLOW_RULE = { question: "format", is: ["music"], atLeast: 0.5, allow: true };

export const DEFAULT_RULES = [
  MUSIC_ALLOW_RULE,
  { question: "format", is: ["tv_or_movie_clip", "youtube_slop"], atLeast: 0.5 },
  { question: "binge_risk", atLeast: 1.4 },
  { question: "learns_something", below: 0.35 },
];

const HTTP_ERRORS = {
  401: "Invalid TypeSafe API key.",
  422: "Jev rejected the request. Check the questions.",
  429: "Rate limited. Try again in a moment.",
  529: "Jev is overloaded. Try again in a moment.",
};

export function fillTemplate(template, video) {
  return template.replace(/\[title\]/gi, video.title).replace(/\[creator\]/gi, video.channel);
}

// ---------- parsing ----------

export function parseQuestions(text) {
  try {
    if (typeof text === "string" && !text.trim()) throw new Error("Add at least one question");
    const q = typeof text === "string" ? JSON.parse(text) : text;
    if (!q || typeof q !== "object" || Array.isArray(q)) throw new Error("Questions must be an object");
    for (const [id, def] of Object.entries(q)) {
      if (!["noul", "choice", "score"].includes(def?.type)) throw new Error(`"${id}" needs a type of noul, choice or score`);
    }
    return { questions: q };
  } catch (e) {
    return { error: e.message };
  }
}

export function parseRules(text, questions) {
  try {
    // An empty box means no rules, not a JSON error.
    const rules = typeof text === "string" ? (text.trim() ? JSON.parse(text) : []) : text;
    if (!Array.isArray(rules)) throw new Error("Rules must be a list");
    for (const r of rules) {
      if (!r?.question) throw new Error("Each rule needs a question");
      if (r.atLeast == null && r.below == null) throw new Error(`Rule for "${r.question}" needs atLeast or below`);
      const def = questions?.[r.question];
      if (questions && !def) throw new Error(`No question called "${r.question}"`);
      if (def?.type === "choice" && !Array.isArray(r.is)) throw new Error(`Rule for "${r.question}" needs an "is" list of options`);
    }
    return { rules };
  } catch (e) {
    return { error: e.message };
  }
}

// ---------- API ----------

const JEV_TIMEOUT_MS = 8000;

export async function callJev({ key, state, questions }) {
  const started = performance.now();
  let res;
  try {
    res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: MODEL, state, questions }),
      signal: AbortSignal.timeout(JEV_TIMEOUT_MS),
    });
  } catch (e) {
    if (e.name === "TimeoutError") throw new Error(`Jev didn't answer within ${JEV_TIMEOUT_MS / 1000} seconds.`);
    throw new Error(`Couldn't reach Jev. Check that the browser allows this extension on api.typesafe.ai.\n${e}`);
  }
  const ms = Math.round(performance.now() - started);
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(`${res.status}: ${HTTP_ERRORS[res.status] ?? "Request failed."}`);
    err.status = res.status;
    err.detail = body ? JSON.stringify(body, null, 2) : "";
    throw err;
  }
  return { response: body, ms };
}

// ---------- decision ----------

function ruleValue(rule, answer) {
  if (answer.type === "choice") {
    const probs = answer.probabilities ?? {};
    return rule.is.reduce((sum, opt) => sum + (probs[opt] ?? (answer.choice === opt ? 1 : 0)), 0);
  }
  if (answer.type === "score") return answer.score ?? 0;
  if (answer.type === "noul") return answer.noul ?? 0;
  return null;
}

function describe(rule, answer, v) {
  const isProb = answer.type !== "score";
  const fmt = (x) => (isProb ? `${Math.round(x * 100)}%` : x.toFixed(2));
  const what = answer.type === "choice" ? `${rule.question} is ${rule.is.join(" or ")}` : rule.question;
  const cmp = rule.atLeast != null && v >= rule.atLeast ? `≥ ${fmt(rule.atLeast)}` : `< ${fmt(rule.below)}`;
  return `${what}: ${fmt(v)} (${cmp})`;
}

function matches(rule, answers) {
  const a = answers?.[rule.question];
  if (!a) return null;
  const v = ruleValue(rule, a);
  if (v == null) return null;
  const hit = (rule.atLeast != null && v >= rule.atLeast) || (rule.below != null && v < rule.below);
  return hit ? describe(rule, a, v) : null;
}

// Returns { block, hits: [readable reasons], allowedBy }. Allow rules win over block rules.
export function evaluateRules(answers, rules) {
  for (const rule of rules.filter((r) => r.allow)) {
    const hit = matches(rule, answers);
    if (hit) return { block: false, hits: [], allowedBy: hit };
  }
  const hits = rules.filter((r) => !r.allow).map((r) => matches(r, answers)).filter(Boolean);
  return { block: hits.length > 0, hits };
}

// ---------- rendering (popup and settings) ----------

export const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const pct = (p) => `${Math.round(p * 100)}%`;

function barRows(entries, topKey) {
  const bars = el("div", "bars");
  for (const [name, p] of entries) {
    const top = name === topKey;
    const track = el("div", "track");
    const fill = el("div", `fill${top ? " top" : ""}`);
    fill.style.width = pct(p);
    track.append(fill);
    bars.append(el("div", `name${top ? " top" : ""}`, name), track, el("div", "pct", pct(p)));
  }
  return bars;
}

function renderAnswer(id, def, a) {
  const box = el("div", "q");
  const head = el("div", "q-head");
  const name = el("div");
  name.append(el("span", "q-name", id), el("span", "q-type", a.type));
  const answer = el("div", "q-answer");
  head.append(name, answer);
  box.append(head);

  if (a.type === "choice") {
    answer.append(el("b", null, a.choice), document.createTextNode(` · ${pct(a.confidence ?? 0)} conf`));
    const probs = Object.entries(a.probabilities ?? {}).sort((x, y) => y[1] - x[1]);
    box.append(barRows(probs, a.choice));
  } else if (a.type === "score") {
    const labels = Array.isArray(def?.criteria) ? def.criteria : Object.values(a.legend ?? {});
    const max = Math.max(1, labels.length - 1);
    answer.append(el("b", null, (a.score ?? 0).toFixed(2)), document.createTextNode(` / ${max} · ${pct(a.confidence ?? 0)} conf`));
    const scale = el("div", "scale");
    const dot = el("div", "dot");
    dot.style.left = `${Math.min(100, Math.max(0, ((a.score ?? 0) / max) * 100))}%`;
    scale.append(dot);
    const sl = el("div", "scale-labels");
    labels.forEach((l) => sl.append(el("span", null, l)));
    box.append(scale, sl);
  } else if (a.type === "noul") {
    const p = a.noul ?? 0;
    const t = `true: ${def?.criteria?.true ?? "true"}`;
    const f = `false: ${def?.criteria?.false ?? "false"}`;
    answer.append(el("b", null, p.toFixed(2)), document.createTextNode(` · ${p >= 0.5 ? "true" : "false"}`));
    box.append(barRows([[t, p], [f, 1 - p]], p >= 0.5 ? t : f));
  } else {
    box.append(el("pre", null, JSON.stringify(a, null, 2)));
  }
  return box;
}

// entry: { response, ms, questions, rules }
export function renderResult(container, entry) {
  container.replaceChildren();
  if (entry.rules) {
    const { block, hits, allowedBy } = evaluateRules(entry.response.answers, entry.rules);
    const verdict = el("div", `verdict ${block ? "block" : "allow"}`);
    verdict.append(el("b", null, block ? "Would be blocked" : "Would be allowed"));
    if (hits.length) {
      const ul = el("ul");
      hits.forEach((h) => ul.append(el("li", null, h)));
      verdict.append(ul);
    } else {
      verdict.append(el("div", null, allowedBy ? `Allow rule matched: ${allowedBy}` : "No block rule matched."));
    }
    container.append(verdict);
  }
  const usage = entry.response.usage ? ` · ${entry.response.usage.input_tokens} tokens` : "";
  container.append(el("div", "result-meta", `${entry.response.model ?? MODEL} · ${entry.ms} ms${usage}`));
  for (const [id, a] of Object.entries(entry.response.answers ?? {})) {
    container.append(renderAnswer(id, entry.questions?.[id], a));
  }
  const raw = el("details", "raw");
  raw.append(el("summary", null, "Raw response"), el("pre", null, JSON.stringify(entry.response, null, 2)));
  container.append(raw);
}

export function renderError(container, err) {
  container.replaceChildren(el("p", "error", err.message));
  if (err.detail) {
    const d = el("details", "raw");
    d.append(el("summary", null, "Response"), el("pre", null, err.detail));
    container.append(d);
  }
}

export function summary(a) {
  if (a.type === "choice") return `${a.choice} ${pct(a.confidence ?? 0)}`;
  if (a.type === "score") return (a.score ?? 0).toFixed(2);
  if (a.type === "noul") return (a.noul ?? 0).toFixed(2);
  return "?";
}
