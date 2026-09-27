// Jev testing: run editable TypeSafe Jev questions against a video and render the answers.
// Testing only. Nothing here feeds into blocking decisions.

const api = globalThis.browser ?? globalThis.chrome;
const ENDPOINT = "https://api.typesafe.ai/v1/systemone";
const MODEL = "jev-latest";
const MAX_HISTORY = 50;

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

const HTTP_ERRORS = {
  401: "Invalid API key.",
  422: "Jev rejected the request. Check the questions.",
  429: "Rate limited. Try again in a moment.",
  529: "Jev is overloaded. Try again in a moment.",
};

export const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const pct = (p) => `${Math.round(p * 100)}%`;

// ---------- storage ----------

export async function loadJevStore() {
  const s = await api.storage.local.get(["labKey", "labQuestions", "labTemplate", "labHistory"]);
  return {
    key: s.labKey ?? "",
    questionsText: s.labQuestions ?? JSON.stringify(DEFAULT_QUESTIONS, null, 2),
    template: s.labTemplate ?? DEFAULT_TEMPLATE,
    history: s.labHistory ?? [],
  };
}

export function saveJevStore({ key, questionsText, template }) {
  return api.storage.local.set({ labKey: key, labQuestions: questionsText, labTemplate: template });
}

export function fillTemplate(template, video) {
  return template.replace(/\[title\]/gi, video.title).replace(/\[creator\]/gi, video.channel);
}

// Returns { questions } or { error }.
export function parseQuestions(text) {
  try {
    const q = JSON.parse(text);
    if (!q || typeof q !== "object" || Array.isArray(q)) throw new Error("Top level must be an object of questions");
    for (const [id, def] of Object.entries(q)) {
      if (!["noul", "choice", "score"].includes(def?.type)) throw new Error(`"${id}" needs a type of noul, choice or score`);
    }
    return { questions: q };
  } catch (e) {
    return { error: e.message };
  }
}

// ---------- API ----------

// Returns the saved history entry, or throws an Error with a readable message.
export async function runJev({ key, state, questions, questionsText, video }) {
  const started = performance.now();
  let res;
  try {
    res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: MODEL, state, questions }),
    });
  } catch (e) {
    throw new Error(`Couldn't reach Jev. Check that Safari allows this extension on api.typesafe.ai.\n${e}`);
  }
  const ms = Math.round(performance.now() - started);
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(`${res.status}: ${HTTP_ERRORS[res.status] ?? "Request failed."}`);
    err.status = res.status;
    err.detail = body ? JSON.stringify(body, null, 2) : "";
    throw err;
  }
  const entry = {
    t: Date.now(),
    ms,
    videoId: video?.videoId ?? null,
    title: video?.title ?? state,
    channel: video?.channel ?? "",
    state,
    questionsText,
    questions,
    response: body,
  };
  const { labHistory = [] } = await api.storage.local.get("labHistory");
  await api.storage.local.set({ labHistory: [entry, ...labHistory].slice(0, MAX_HISTORY) });
  return entry;
}

// ---------- rendering ----------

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

export function renderResult(container, entry) {
  const meta = el("div", "result-meta");
  const usage = entry.response.usage ? ` · ${entry.response.usage.input_tokens} tokens` : "";
  meta.textContent = `${entry.response.model ?? MODEL} · ${entry.ms} ms${usage}`;
  container.replaceChildren(meta);
  for (const [id, a] of Object.entries(entry.response.answers ?? {})) {
    container.append(renderAnswer(id, entry.questions[id], a));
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
