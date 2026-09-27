import {
  loadJevStore,
  saveJevStore,
  fillTemplate,
  parseQuestions,
  runJev,
  renderResult,
  renderError,
  summary,
  el,
  DEFAULT_QUESTIONS,
} from "./jev.js";

const api = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);

// ---------- tabs ----------

function showTab(name) {
  for (const t of ["jev", "today"]) {
    $(`tab-${t}`).setAttribute("aria-selected", String(t === name));
    $(`panel-${t}`).hidden = t !== name;
  }
}
$("tab-jev").addEventListener("click", () => showTab("jev"));
$("tab-today").addEventListener("click", () => showTab("today"));

// ---------- Today ----------

async function renderToday() {
  const { settings, stats, today } = await api.runtime.sendMessage({ type: "getState" });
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
  const info = await api.runtime.sendMessage({ type: "videoInfo", videoId });
  if (!info?.channelId) return;
  const btn = $("block-channel");
  btn.textContent = `Block channel “${info.channel}”`;
  $("channel").hidden = false;
  btn.addEventListener("click", async () => {
    await api.runtime.sendMessage({ type: "blockChannel", channelId: info.channelId });
    await api.tabs.reload(tab.id);
    window.close();
  });
}

// ---------- Jev test ----------

let video = null;
let store;

function validate() {
  const { questions, error } = parseQuestions($("questions").value);
  $("questions").classList.toggle("invalid", Boolean(error));
  $("json-status").classList.toggle("bad", Boolean(error));
  $("json-status").textContent = error ?? `${Object.keys(questions).length} questions`;
  if (error) $("edit").open = true;
  return questions ?? null;
}

let saveTimer;
function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveJevStore({ key: $("key").value.trim(), questionsText: $("questions").value, template: $("template").value });
  }, 250);
}

function updateKeySummary() {
  $("key-summary").textContent = $("key").value.trim() ? "TypeSafe API key ✓" : "TypeSafe API key (not set)";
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
  $("run-status").textContent = "Running…";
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
  const { labHistory = [] } = await api.storage.local.get("labHistory");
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
  await api.storage.local.set({ labHistory: [] });
  renderHistory();
});

// ---------- start ----------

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

  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  const videoId = tab?.url ? watchVideoId(tab.url) : null;
  if (!videoId) {
    showTab("today");
    return;
  }
  showTab("jev");
  channelButton(tab, videoId);
  $("video-title").textContent = "Loading video…";
  const meta = await api.runtime.sendMessage({ type: "videoMeta", videoId });
  if (!meta?.title) {
    $("video-title").textContent = "Couldn't load this video's details.";
    return;
  }
  video = meta;
  $("video-title").textContent = meta.title;
  const len = meta.lengthSeconds ? ` · ${Math.floor(meta.lengthSeconds / 60)}:${String(meta.lengthSeconds % 60).padStart(2, "0")}` : "";
  $("video-meta").textContent = `${meta.channel}${len}`;
  $("state").value = fillTemplate($("template").value, meta);
  if ($("key").value.trim()) run();
  else $("key-box").open = true;
}

init();
