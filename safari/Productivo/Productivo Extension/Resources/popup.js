(() => {
  // extension/src/jev.js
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
  var HTTP_ERRORS = {
    401: "Invalid API key.",
    422: "Jev rejected the request. Check the questions.",
    429: "Rate limited. Try again in a moment.",
    529: "Jev is overloaded. Try again in a moment."
  };
  var el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  var pct = (p) => `${Math.round(p * 100)}%`;
  async function loadJevStore() {
    const s = await api.storage.local.get(["labKey", "labQuestions", "labTemplate", "labHistory"]);
    return {
      key: s.labKey ?? "",
      questionsText: s.labQuestions ?? JSON.stringify(DEFAULT_QUESTIONS, null, 2),
      template: s.labTemplate ?? DEFAULT_TEMPLATE,
      history: s.labHistory ?? []
    };
  }
  function saveJevStore({ key, questionsText, template }) {
    return api.storage.local.set({ labKey: key, labQuestions: questionsText, labTemplate: template });
  }
  function fillTemplate(template, video2) {
    return template.replace(/\[title\]/gi, video2.title).replace(/\[creator\]/gi, video2.channel);
  }
  function parseQuestions(text) {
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
  async function runJev({ key, state, questions, questionsText, video: video2 }) {
    const started = performance.now();
    let res;
    try {
      res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: MODEL, state, questions })
      });
    } catch (e) {
      throw new Error(`Couldn't reach Jev. Check that Safari allows this extension on api.typesafe.ai.
${e}`);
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
      videoId: video2?.videoId ?? null,
      title: video2?.title ?? state,
      channel: video2?.channel ?? "",
      state,
      questionsText,
      questions,
      response: body
    };
    const { labHistory = [] } = await api.storage.local.get("labHistory");
    await api.storage.local.set({ labHistory: [entry, ...labHistory].slice(0, MAX_HISTORY) });
    return entry;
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
      answer.append(el("b", null, a.choice), document.createTextNode(` \xB7 ${pct(a.confidence ?? 0)} conf`));
      const probs = Object.entries(a.probabilities ?? {}).sort((x, y) => y[1] - x[1]);
      box.append(barRows(probs, a.choice));
    } else if (a.type === "score") {
      const labels = Array.isArray(def?.criteria) ? def.criteria : Object.values(a.legend ?? {});
      const max = Math.max(1, labels.length - 1);
      answer.append(el("b", null, (a.score ?? 0).toFixed(2)), document.createTextNode(` / ${max} \xB7 ${pct(a.confidence ?? 0)} conf`));
      const scale = el("div", "scale");
      const dot = el("div", "dot");
      dot.style.left = `${Math.min(100, Math.max(0, (a.score ?? 0) / max * 100))}%`;
      scale.append(dot);
      const sl = el("div", "scale-labels");
      labels.forEach((l) => sl.append(el("span", null, l)));
      box.append(scale, sl);
    } else if (a.type === "noul") {
      const p = a.noul ?? 0;
      const t = `true: ${def?.criteria?.true ?? "true"}`;
      const f = `false: ${def?.criteria?.false ?? "false"}`;
      answer.append(el("b", null, p.toFixed(2)), document.createTextNode(` \xB7 ${p >= 0.5 ? "true" : "false"}`));
      box.append(barRows([[t, p], [f, 1 - p]], p >= 0.5 ? t : f));
    } else {
      box.append(el("pre", null, JSON.stringify(a, null, 2)));
    }
    return box;
  }
  function renderResult(container, entry) {
    const meta = el("div", "result-meta");
    const usage = entry.response.usage ? ` \xB7 ${entry.response.usage.input_tokens} tokens` : "";
    meta.textContent = `${entry.response.model ?? MODEL} \xB7 ${entry.ms} ms${usage}`;
    container.replaceChildren(meta);
    for (const [id, a] of Object.entries(entry.response.answers ?? {})) {
      container.append(renderAnswer(id, entry.questions[id], a));
    }
    const raw = el("details", "raw");
    raw.append(el("summary", null, "Raw response"), el("pre", null, JSON.stringify(entry.response, null, 2)));
    container.append(raw);
  }
  function renderError(container, err) {
    container.replaceChildren(el("p", "error", err.message));
    if (err.detail) {
      const d = el("details", "raw");
      d.append(el("summary", null, "Response"), el("pre", null, err.detail));
      container.append(d);
    }
  }
  function summary(a) {
    if (a.type === "choice") return `${a.choice} ${pct(a.confidence ?? 0)}`;
    if (a.type === "score") return (a.score ?? 0).toFixed(2);
    if (a.type === "noul") return (a.noul ?? 0).toFixed(2);
    return "?";
  }

  // extension/src/popup.js
  var api2 = globalThis.browser ?? globalThis.chrome;
  var $ = (id) => document.getElementById(id);
  function showTab(name) {
    for (const t of ["jev", "today"]) {
      $(`tab-${t}`).setAttribute("aria-selected", String(t === name));
      $(`panel-${t}`).hidden = t !== name;
    }
  }
  $("tab-jev").addEventListener("click", () => showTab("jev"));
  $("tab-today").addEventListener("click", () => showTab("today"));
  async function renderToday() {
    const { settings, stats, today } = await api2.runtime.sendMessage({ type: "getState" });
    const day = stats[today] ?? { blocked: {}, videosBlocked: 0, reels: 0, log: [] };
    const pages = Object.values(day.blocked).reduce((a, b) => a + b, 0);
    $("s-blocked").textContent = pages;
    $("s-videos").textContent = day.videosBlocked;
    $("s-reels").textContent = `${day.reels}/${settings.dailyReelLimit}`;
    const log = $("log");
    log.replaceChildren();
    const entries = day.log.slice(-10).reverse();
    if (!entries.length) log.append(el("li", "muted", "Nothing yet today."));
    for (const e of entries) {
      const li = el("li");
      const what = el("div", "what");
      what.append(el("span", `tag ${e.verdict}`, e.verdict === "block" ? "BLOCKED" : "ALLOWED"), document.createTextNode(e.what));
      li.append(what, el("div", "why", e.reason + (e.source === "claude" ? " (Claude)" : "")));
      log.append(li);
    }
  }
  async function channelButton(tab, videoId) {
    const info = await api2.runtime.sendMessage({ type: "videoInfo", videoId });
    if (!info?.channelId) return;
    const btn = $("block-channel");
    btn.textContent = `Block channel \u201C${info.channel}\u201D`;
    $("channel").hidden = false;
    btn.addEventListener("click", async () => {
      await api2.runtime.sendMessage({ type: "blockChannel", channelId: info.channelId });
      await api2.tabs.reload(tab.id);
      window.close();
    });
  }
  var video = null;
  var store;
  function validate() {
    const { questions, error } = parseQuestions($("questions").value);
    $("questions").classList.toggle("invalid", Boolean(error));
    $("json-status").classList.toggle("bad", Boolean(error));
    $("json-status").textContent = error ?? `${Object.keys(questions).length} questions`;
    if (error) $("edit").open = true;
    return questions ?? null;
  }
  var saveTimer;
  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveJevStore({ key: $("key").value.trim(), questionsText: $("questions").value, template: $("template").value });
    }, 250);
  }
  function updateKeySummary() {
    $("key-summary").textContent = $("key").value.trim() ? "TypeSafe API key \u2713" : "TypeSafe API key (not set)";
  }
  async function run() {
    const questions = validate();
    if (!questions) return;
    const key = $("key").value.trim();
    if (!key) {
      $("key-box").open = true;
      $("key").focus();
      $("run-status").textContent = "Add your TypeSafe API key first.";
      return;
    }
    const state = $("state").value.trim();
    if (!state) {
      $("run-status").textContent = "Open a YouTube video or type a state.";
      return;
    }
    $("run").disabled = true;
    $("run-status").textContent = "Running\u2026";
    try {
      const entry = await runJev({ key, state, questions, questionsText: $("questions").value, video });
      renderResult($("result"), entry);
      $("run-status").textContent = "";
      await renderHistory();
    } catch (e) {
      renderError($("result"), e);
      $("run-status").textContent = "";
      if (e.status === 401) $("key-box").open = true;
    } finally {
      $("run").disabled = false;
    }
  }
  async function renderHistory() {
    const { labHistory = [] } = await api2.storage.local.get("labHistory");
    $("history-count").textContent = labHistory.length ? `(${labHistory.length})` : "";
    const list = $("history");
    list.replaceChildren();
    if (!labHistory.length) list.append(el("p", "muted small", "No runs yet."));
    for (const entry of labHistory) {
      const row = el("div", "run");
      row.append(el("div", "run-title", entry.title));
      const chips = el("div", "chips");
      for (const [id, a] of Object.entries(entry.response.answers ?? {})) {
        const c = el("span");
        c.append(document.createTextNode(`${id}: `), el("b", null, summary(a)));
        chips.append(c);
      }
      row.append(chips);
      row.title = "Show this run and restore its state and questions";
      row.addEventListener("click", () => {
        renderResult($("result"), entry);
        $("state").value = entry.state;
        $("questions").value = entry.questionsText;
        validate();
        saveSoon();
        window.scrollTo({ top: 0 });
      });
      list.append(row);
    }
  }
  $("run").addEventListener("click", run);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !$("panel-jev").hidden) {
      e.preventDefault();
      run();
    }
  });
  $("template").addEventListener("input", () => {
    if (video) $("state").value = fillTemplate($("template").value, video);
    saveSoon();
  });
  $("questions").addEventListener("input", () => {
    validate();
    saveSoon();
  });
  $("questions").addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    e.preventDefault();
    e.target.setRangeText("  ", e.target.selectionStart, e.target.selectionEnd, "end");
    validate();
    saveSoon();
  });
  $("reset-questions").addEventListener("click", () => {
    $("questions").value = JSON.stringify(DEFAULT_QUESTIONS, null, 2);
    validate();
    saveSoon();
  });
  $("key").addEventListener("input", () => {
    updateKeySummary();
    saveSoon();
  });
  $("clear-history").addEventListener("click", async () => {
    await api2.storage.local.set({ labHistory: [] });
    renderHistory();
  });
  function watchVideoId(url) {
    try {
      const u = new URL(url);
      return /(^|\.)youtube\.com$/.test(u.hostname) && u.pathname === "/watch" ? u.searchParams.get("v") : null;
    } catch {
      return null;
    }
  }
  async function init() {
    store = await loadJevStore();
    $("key").value = store.key;
    $("questions").value = store.questionsText;
    $("template").value = store.template;
    updateKeySummary();
    validate();
    renderHistory();
    renderToday();
    const [tab] = await api2.tabs.query({ active: true, currentWindow: true });
    const videoId = tab?.url ? watchVideoId(tab.url) : null;
    if (!videoId) {
      showTab("today");
      return;
    }
    showTab("jev");
    channelButton(tab, videoId);
    $("video-title").textContent = "Loading video\u2026";
    const meta = await api2.runtime.sendMessage({ type: "videoMeta", videoId });
    if (!meta?.title) {
      $("video-title").textContent = "Couldn't load this video's details.";
      return;
    }
    video = meta;
    $("video-title").textContent = meta.title;
    const len = meta.lengthSeconds ? ` \xB7 ${Math.floor(meta.lengthSeconds / 60)}:${String(meta.lengthSeconds % 60).padStart(2, "0")}` : "";
    $("video-meta").textContent = `${meta.channel}${len}`;
    $("state").value = fillTemplate($("template").value, meta);
    if ($("key").value.trim()) run();
    else $("key-box").open = true;
  }
  init();
})();
