import { SITE_NAMES } from "./limits.js";
import { fillTemplate, parseQuestions, parseRules, callJev, renderResult, renderError, el } from "./jev.js";

const api = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);
const MAX_HISTORY = 50;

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

function renderToday(settings, stats, today) {
  const day = stats[today] ?? { blocked: {}, videosBlocked: 0, reels: 0, log: [] };
  $("s-blocked").textContent = Object.values(day.blocked).reduce((a, b) => a + b, 0);
  $("s-videos").textContent = day.videosBlocked;
  $("s-reels").textContent = `${day.reels}/${settings.dailyReelLimit}`;

  const usage = $("usage");
  usage.replaceChildren();
  for (const [site, name] of Object.entries(SITE_NAMES)) {
    const usedMin = Math.floor((day.time?.[site] ?? 0) / 60);
    const limit = settings.dailyLimits?.[site] ?? 0;
    if (!limit && !usedMin) continue;
    const li = el("li");
    const track = el("div", "track");
    const fill = el("div", `fill${limit && usedMin >= limit ? " over" : ""}`);
    fill.style.width = limit ? `${Math.min(100, (usedMin / limit) * 100)}%` : "0%";
    track.append(fill);
    li.append(el("span", null, name), track, el("span", "amount", limit ? `${usedMin} / ${limit} min` : `${usedMin} min`));
    usage.append(li);
  }

  const log = $("log");
  log.replaceChildren();
  const entries = day.log.slice(-10).reverse();
  if (!entries.length) log.append(el("li", "muted", "Nothing yet today."));
  for (const e of entries) {
    const li = el("li");
    const what = el("div", "what");
    what.append(el("span", `tag ${e.verdict}`, e.verdict === "block" ? "BLOCKED" : "ALLOWED"), document.createTextNode(e.what));
    li.append(what, el("div", "why", e.reason));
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

let settings;
let video = null;

// Checks both JSON boxes; returns { questions, rules } or null.
function validate() {
  const q = parseQuestions($("questions").value);
  const r = q.error ? { error: null } : parseRules($("rules").value, q.questions);
  $("questions").classList.toggle("invalid", Boolean(q.error));
  $("rules").classList.toggle("invalid", Boolean(r.error));
  const error = q.error ?? r.error;
  $("edit-status").classList.toggle("bad", Boolean(error));
  $("edit-status").textContent = error ?? "";
  if (error) $("edit").open = true;
  return error ? null : { questions: q.questions, rules: r.rules };
}

let saveTimer;
function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    api.storage.local.set({
      labQuestions: $("questions").value,
      labRules: $("rules").value,
      labTemplate: $("template").value,
    });
  }, 250);
}

function fillEditors({ questions, rules, template }) {
  $("questions").value = typeof questions === "string" ? questions : JSON.stringify(questions, null, 2);
  $("rules").value = typeof rules === "string" ? rules : JSON.stringify(rules, null, 2);
  $("template").value = template;
  validate();
}

async function run() {
  const parsed = validate();
  if (!parsed) return;
  if (!settings.jevKey) {
    $("run-status").textContent = "Add your TypeSafe API key in Settings.";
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
    const { response, ms } = await callJev({ key: settings.jevKey, state, questions: parsed.questions });
    const entry = {
      t: Date.now(),
      ms,
      videoId: video?.videoId ?? null,
      title: video?.title ?? state,
      channel: video?.channel ?? "",
      state,
      questions: parsed.questions,
      rules: parsed.rules,
      response,
    };
    renderResult($("result"), entry);
    $("run-status").textContent = "";
    const { labHistory = [] } = await api.storage.local.get("labHistory");
    await api.storage.local.set({ labHistory: [entry, ...labHistory].slice(0, MAX_HISTORY) });
  } catch (e) {
    renderError($("result"), e);
    $("run-status").textContent = "";
  } finally {
    $("run").disabled = false;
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
for (const id of ["questions", "rules"]) {
  $(id).addEventListener("input", () => {
    validate();
    saveSoon();
  });
  $(id).addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    e.preventDefault();
    e.target.setRangeText("  ", e.target.selectionStart, e.target.selectionEnd, "end");
    validate();
    saveSoon();
  });
}

$("use-for-blocking").addEventListener("click", async () => {
  const parsed = validate();
  if (!parsed) return;
  const { pending } = await api.runtime.sendMessage({
    type: "saveSettings",
    settings: { jevQuestions: parsed.questions, jevRules: parsed.rules, stateTemplate: $("template").value },
  });
  $("edit-note").textContent = pending
    ? `Saved. The blocker switches to these on ${new Date(pending.applyAt).toLocaleString()}.`
    : "The blocker already uses these.";
});

$("load-blocking").addEventListener("click", () => {
  fillEditors({ questions: settings.jevQuestions, rules: settings.jevRules, template: settings.stateTemplate });
  if (video) $("state").value = fillTemplate($("template").value, video);
  saveSoon();
  $("edit-note").textContent = "Loaded the questions and rules the blocker uses now.";
});

// ---------- pause ----------

function renderPause() {
  const paused = Boolean(settings.jevPaused);
  $("pause-row").classList.toggle("paused", paused);
  $("pause-label").textContent = paused
    ? "Jev is paused. Videos are judged by title patterns only."
    : "Jev is checking every video you open.";
  $("pause").textContent = paused ? "Resume Jev" : "Pause Jev";
}

$("pause").addEventListener("click", async () => {
  const { settings: next } = await api.runtime.sendMessage({
    type: "saveSettings",
    settings: { jevPaused: !settings.jevPaused },
  });
  settings = next;
  renderPause();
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
  const state = await api.runtime.sendMessage({ type: "getState" });
  settings = state.settings;
  renderPause();
  renderToday(settings, state.stats, state.today);

  // Test edits persist between popups; they start from what the blocker uses.
  const lab = await api.storage.local.get(["labQuestions", "labRules", "labTemplate"]);
  fillEditors({
    questions: lab.labQuestions ?? settings.jevQuestions,
    rules: lab.labRules ?? settings.jevRules,
    template: lab.labTemplate ?? settings.stateTemplate,
  });

  let tab;
  try {
    [tab] = await api.tabs.query({ active: true, currentWindow: true });
  } catch {}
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
  const len = meta.lengthSeconds
    ? ` · ${Math.floor(meta.lengthSeconds / 60)}:${String(meta.lengthSeconds % 60).padStart(2, "0")}`
    : "";
  $("video-meta").textContent = `${meta.channel}${len}`;
  $("state").value = fillTemplate($("template").value, meta);
  if (settings.jevKey) run();
  else $("run-status").textContent = "Add your TypeSafe API key in Settings.";
}

init();
