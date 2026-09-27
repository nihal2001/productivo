(() => {
  // extension/src/lab.js
  var api = globalThis.browser ?? globalThis.chrome;
  var ENDPOINT = "https://api.typesafe.ai/v1/systemone";
  var MODEL = "jev-latest";
  var MAX_HISTORY = 50;
  var DEFAULT_TEMPLATE = "[Title]. Posted by [Creator]";
  var DEFAULT_QUESTIONS = {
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
        youtube_slop: "Reactions, pranks, challenges, gossip, memes, skits or drama"
      }
    },
    binge_risk: {
      type: "score",
      instructions: "How likely is this video to lead to watching another one just like it?",
      criteria: ["Self-contained, one and done", "Might lead to one more", "Made for endless watching"]
    },
    learns_something: {
      type: "noul",
      instructions: "Would watching this most likely teach the viewer something substantive?",
      criteria: { true: "Substantive information or skill", false: "Mainly entertainment" }
    },
    "The Creator": {
      type: "noul",
      instructions: "Is this creator known for making informative or educational content",
      criteria: { true: "Informative and thought provoking", false: "Mainly slop" }
    }
  };
  var $ = (id) => document.getElementById(id);
  var el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  var pct = (p) => `${Math.round(p * 100)}%`;
  var video = null;
  var history = [];
  async function loadStored() {
    const s = await api.storage.local.get(["labKey", "labQuestions", "labTemplate", "labHistory"]);
    $("key").value = s.labKey ?? "";
    $("questions").value = s.labQuestions ?? JSON.stringify(DEFAULT_QUESTIONS, null, 2);
    $("template").value = s.labTemplate ?? DEFAULT_TEMPLATE;
    history = s.labHistory ?? [];
    updateKeySummary();
    validateQuestions();
    renderHistory();
  }
  var saveTimer;
  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      api.storage.local.set({
        labKey: $("key").value.trim(),
        labQuestions: $("questions").value,
        labTemplate: $("template").value
      });
    }, 300);
  }
  function updateKeySummary() {
    $("key-summary").textContent = $("key").value.trim() ? "TypeSafe API key \u2713" : "TypeSafe API key (not set)";
  }
  function parseVideoId(input) {
    input = input.trim();
    if (/^[\w-]{11}$/.test(input)) return input;
    try {
      const u = new URL(input.startsWith("http") ? input : `https://${input}`);
      if (u.hostname === "youtu.be") return u.pathname.slice(1, 12);
      if (u.searchParams.get("v")) return u.searchParams.get("v");
      const m = u.pathname.match(/\/(shorts|embed|live)\/([\w-]{11})/);
      if (m) return m[2];
    } catch {
    }
    return null;
  }
  function fmtDuration(s) {
    if (!s) return "";
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, "0")}`;
  }
  function buildState() {
    if (!video) return;
    $("state").value = $("template").value.replace(/\[title\]/gi, video.title).replace(/\[creator\]/gi, video.channel);
  }
  async function loadVideo() {
    const id = parseVideoId($("video").value);
    if (!id) {
      $("video-hint").textContent = "That doesn't look like a YouTube link or video ID.";
      return false;
    }
    $("video-hint").textContent = "Loading\u2026";
    const meta = await api.runtime.sendMessage({ type: "videoMeta", videoId: id });
    if (!meta?.title) {
      $("video-hint").textContent = "Couldn't load that video's details.";
      return false;
    }
    video = meta;
    $("video").value = `https://www.youtube.com/watch?v=${id}`;
    $("video-hint").textContent = [meta.title, meta.channel, fmtDuration(meta.lengthSeconds)].filter(Boolean).join(" \xB7 ");
    buildState();
    return true;
  }
  function validateQuestions() {
    const status = $("json-status");
    try {
      const q = JSON.parse($("questions").value);
      if (!q || typeof q !== "object" || Array.isArray(q)) throw new Error("Top level must be an object of questions");
      for (const [id, def] of Object.entries(q)) {
        if (!["noul", "choice", "score"].includes(def?.type)) throw new Error(`"${id}" needs a type of noul, choice or score`);
      }
      $("questions").classList.remove("invalid");
      status.classList.remove("bad");
      status.textContent = `${Object.keys(q).length} questions`;
      return q;
    } catch (e) {
      $("questions").classList.add("invalid");
      status.classList.add("bad");
      status.textContent = e.message;
      return null;
    }
  }
  var HTTP_ERRORS = {
    401: "Invalid API key.",
    422: "Jev rejected the request. Check the questions.",
    429: "Rate limited. Try again in a moment.",
    529: "Jev is overloaded. Try again in a moment."
  };
  async function run() {
    const questions = validateQuestions();
    if (!questions) return;
    const key = $("key").value.trim();
    if (!key) {
      $("key").closest("details").open = true;
      $("key").focus();
      $("run-status").textContent = "Add your TypeSafe API key first.";
      return;
    }
    if ($("video").value && (!video || parseVideoId($("video").value) !== video.videoId)) {
      if (!await loadVideo()) return;
    }
    const state = $("state").value.trim();
    if (!state) {
      $("run-status").textContent = "Load a video or type a state first.";
      return;
    }
    $("run").disabled = true;
    $("run-status").textContent = "Running\u2026";
    const started = performance.now();
    try {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: MODEL, state, questions })
      });
      const ms = Math.round(performance.now() - started);
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const detail = body ? JSON.stringify(body, null, 2) : "";
        renderError(`${res.status}: ${HTTP_ERRORS[res.status] ?? "Request failed."}`, detail);
        $("run-status").textContent = "";
        if (res.status === 401) $("key").closest("details").open = true;
        return;
      }
      const entry = {
        t: Date.now(),
        ms,
        videoId: video?.videoId ?? null,
        title: video?.title ?? state,
        channel: video?.channel ?? "",
        state,
        questionsText: $("questions").value,
        questions,
        response: body
      };
      history.unshift(entry);
      history = history.slice(0, MAX_HISTORY);
      await api.storage.local.set({ labHistory: history });
      renderResult(entry);
      renderHistory();
      $("run-status").textContent = `${ms} ms`;
    } catch (e) {
      renderError("Couldn't reach Jev.", String(e));
      $("run-status").textContent = "";
    } finally {
      $("run").disabled = false;
    }
  }
  function renderError(message, detail) {
    const card = $("result");
    card.className = "card";
    card.replaceChildren(el("p", "error", message));
    if (detail) {
      const d = el("details", "raw");
      d.append(el("summary", null, "Response"), el("pre", null, detail));
      card.append(d);
    }
  }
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
      answer.innerHTML = "";
      answer.append(el("b", null, a.choice), document.createTextNode(`  \xB7  confidence ${pct(a.confidence ?? 0)}`));
      const probs = Object.entries(a.probabilities ?? {}).sort((x, y) => y[1] - x[1]);
      box.append(barRows(probs, a.choice));
    } else if (a.type === "score") {
      const labels = Array.isArray(def?.criteria) ? def.criteria : Object.values(a.legend ?? {});
      const max = Math.max(1, labels.length - 1);
      answer.append(el("b", null, (a.score ?? 0).toFixed(2)), document.createTextNode(` / ${max}  \xB7  confidence ${pct(a.confidence ?? 0)}`));
      const scale = el("div", "scale");
      const dot = el("div", "dot");
      dot.style.left = `${Math.min(100, Math.max(0, (a.score ?? 0) / max * 100))}%`;
      scale.append(dot);
      const sl = el("div", "scale-labels");
      labels.forEach((l) => sl.append(el("span", null, l)));
      box.append(scale, sl);
      if (a.probabilities) {
        const probs = Object.entries(a.probabilities).map(([k, p]) => [labels[Number(k)] ?? k, p]);
        const top = probs.reduce((m, x) => x[1] > m[1] ? x : m, probs[0]);
        box.append(el("div", null, "\xA0"), barRows(probs, top?.[0]));
      }
    } else if (a.type === "noul") {
      const p = a.noul ?? 0;
      const labelTrue = def?.criteria?.true ?? "true";
      const labelFalse = def?.criteria?.false ?? "false";
      answer.append(el("b", null, p.toFixed(2)), document.createTextNode(`  \xB7  ${p >= 0.5 ? "true" : "false"}`));
      box.append(
        barRows(
          [
            [`true: ${labelTrue}`, p],
            [`false: ${labelFalse}`, 1 - p]
          ],
          p >= 0.5 ? `true: ${labelTrue}` : `false: ${labelFalse}`
        )
      );
    } else {
      box.append(el("pre", null, JSON.stringify(a, null, 2)));
    }
    return box;
  }
  function renderResult(entry) {
    const card = $("result");
    card.className = "card";
    const head = el("div", "result-head");
    head.append(el("div", "title", entry.title));
    const usage = entry.response.usage ? ` \xB7 ${entry.response.usage.input_tokens} input tokens` : "";
    head.append(el("div", "meta", `State: "${entry.state}"`));
    head.append(el("div", "meta", `${entry.response.model ?? MODEL} \xB7 ${entry.ms} ms${usage}`));
    card.replaceChildren(head);
    for (const [id, a] of Object.entries(entry.response.answers ?? {})) {
      card.append(renderAnswer(id, entry.questions[id], a));
    }
    const raw = el("details", "raw");
    raw.append(el("summary", null, "Raw response"), el("pre", null, JSON.stringify(entry.response, null, 2)));
    card.append(raw);
  }
  function summary(a) {
    if (a.type === "choice") return `${a.choice} ${pct(a.confidence ?? 0)}`;
    if (a.type === "score") return (a.score ?? 0).toFixed(2);
    if (a.type === "noul") return (a.noul ?? 0).toFixed(2);
    return "?";
  }
  function renderHistory() {
    const list = $("history");
    list.replaceChildren();
    if (!history.length) {
      list.append(el("p", "muted", "No runs yet."));
      return;
    }
    history.forEach((entry) => {
      const row = el("div", "run");
      const time = new Date(entry.t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
      row.append(el("div", "run-title", `${entry.title}`));
      const chips = el("div", "chips");
      chips.append(el("span", null, time));
      for (const [id, a] of Object.entries(entry.response.answers ?? {})) {
        const c = el("span");
        c.append(document.createTextNode(`${id}: `), el("b", null, summary(a)));
        chips.append(c);
      }
      row.append(chips);
      row.title = "Show this run and restore its state and questions";
      row.addEventListener("click", () => {
        renderResult(entry);
        $("state").value = entry.state;
        $("questions").value = entry.questionsText;
        if (entry.videoId) {
          $("video").value = `https://www.youtube.com/watch?v=${entry.videoId}`;
          video = { videoId: entry.videoId, title: entry.title, channel: entry.channel };
          $("video-hint").textContent = `${entry.title} \xB7 ${entry.channel}`;
        }
        validateQuestions();
        saveSoon();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
      list.append(row);
    });
  }
  $("load").addEventListener("click", loadVideo);
  $("video").addEventListener("keydown", (e) => e.key === "Enter" && loadVideo());
  $("template").addEventListener("input", () => {
    buildState();
    saveSoon();
  });
  $("questions").addEventListener("input", () => {
    validateQuestions();
    saveSoon();
  });
  $("questions").addEventListener("keydown", (e) => {
    if (e.key === "Tab") {
      e.preventDefault();
      const t = e.target;
      const { selectionStart: s, selectionEnd: end } = t;
      t.setRangeText("  ", s, end, "end");
      validateQuestions();
      saveSoon();
    }
  });
  $("key").addEventListener("input", () => {
    updateKeySummary();
    saveSoon();
  });
  $("run").addEventListener("click", run);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      run();
    }
  });
  $("reset-questions").addEventListener("click", () => {
    $("questions").value = JSON.stringify(DEFAULT_QUESTIONS, null, 2);
    validateQuestions();
    saveSoon();
  });
  $("clear-history").addEventListener("click", async () => {
    history = [];
    await api.storage.local.set({ labHistory: [] });
    renderHistory();
  });
  async function openFromParams(params) {
    const v = params.get("v");
    if (!v) return;
    $("video").value = v;
    if (await loadVideo() && params.get("run") === "1") run();
  }
  api.runtime.onMessage.addListener((msg) => {
    if (msg.type === "labOpenVideo") openFromParams(new URLSearchParams({ v: msg.videoId, run: "1" }));
  });
  loadStored().then(() => openFromParams(new URLSearchParams(location.search)));
})();
