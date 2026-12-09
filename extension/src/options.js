import { parseQuestions, parseRules, evaluateRules, renderResult, summary, el } from "./jev.js";

const api = globalThis.browser ?? globalThis.chrome;

const LISTS = ["blockedChannels", "allowedChannels", "blockedKeywords"];
const BOOLS = ["jevPaused", "allowSubscriptionsFeed", "allowRecommendations"];
const NUMS = ["dailyReelLimit"];
const TEXTS = ["jevKey", "stateTemplate"];
const JSONS = ["jevQuestions", "jevRules"];

const LABELS = {
  jevKey: "TypeSafe API key",
  jevPaused: "Pause Jev",
  jevQuestions: "Jev questions",
  jevRules: "Jev block rules",
  stateTemplate: "State template",
  blockedChannels: "Blocked channels",
  allowedChannels: "Always-allowed channels",
  blockedKeywords: "Blocked keywords",
  allowSubscriptionsFeed: "Subscriptions feed",
  allowRecommendations: "YouTube recommendations",
  dailyReelLimit: "Daily reel limit",
  quietHours: "Quiet hours",
};

const $ = (id) => document.getElementById(id);
let current;

function fill(settings) {
  for (const k of LISTS) $(k).value = settings[k].join("\n");
  for (const k of BOOLS) $(k).checked = settings[k];
  for (const k of NUMS) $(k).value = settings[k];
  for (const k of TEXTS) $(k).value = settings[k];
  for (const k of JSONS) $(k).value = JSON.stringify(settings[k], null, 2);
  $("quiet-from").value = settings.quietHours?.from ?? "";
  $("quiet-to").value = settings.quietHours?.to ?? "";
  validateJson();
}

// Returns { questions, rules } or null, and marks the broken box.
function validateJson() {
  const q = parseQuestions($("jevQuestions").value);
  const r = q.error ? { error: "Fix the questions first" } : parseRules($("jevRules").value, q.questions);
  for (const [box, status, res] of [["jevQuestions", "q-status", q], ["jevRules", "r-status", r]]) {
    $(box).classList.toggle("invalid", Boolean(res.error));
    $(status).classList.toggle("bad", Boolean(res.error));
    $(status).textContent = res.error ?? "";
  }
  return q.error || r.error ? null : { questions: q.questions, rules: r.rules };
}

function read() {
  const parsed = validateJson();
  if (!parsed) return null;
  const out = { jevQuestions: parsed.questions, jevRules: parsed.rules };
  for (const k of LISTS) out[k] = $(k).value.split("\n").map((s) => s.trim()).filter(Boolean);
  for (const k of BOOLS) out[k] = $(k).checked;
  for (const k of NUMS) out[k] = Math.max(0, parseInt($(k).value, 10) || 0);
  for (const k of TEXTS) out[k] = $(k).value.trim();
  const from = $("quiet-from").value;
  const to = $("quiet-to").value;
  out.quietHours = from && to ? { from, to } : { from: "", to: "" };
  return out;
}

function showPending(pending) {
  $("pending").hidden = !pending;
  if (!pending) return;
  $("pending-when").textContent = `Applies ${new Date(pending.applyAt).toLocaleString()}.`;
  $("pending-list").replaceChildren(...Object.keys(pending.changes).map((k) => el("li", null, LABELS[k] ?? k)));
}

async function load() {
  const { settings, pending } = await api.runtime.sendMessage({ type: "getState" });
  current = settings;
  // Show queued values in the form so saving other edits doesn't cancel them.
  fill({ ...settings, ...(pending?.changes ?? {}) });
  showPending(pending);
}

function setStatus(text, bad = false) {
  $("status").textContent = text;
  $("status").classList.toggle("bad", bad);
}

$("save").addEventListener("click", async () => {
  const next = read();
  if (!next) {
    setStatus("Fix the Jev JSON before saving.", true);
    return;
  }
  const { pending } = await api.runtime.sendMessage({ type: "saveSettings", settings: next });
  await load();
  setStatus(pending ? "Saved. Some changes wait 24 hours." : "Saved.");
});

$("cancel-pending").addEventListener("click", async () => {
  // Saving the current values for the queued keys cancels them.
  await api.runtime.sendMessage({ type: "saveSettings", settings: current });
  await load();
  setStatus("Pending changes cancelled.");
});

$("clear-cache").addEventListener("click", async () => {
  await api.runtime.sendMessage({ type: "clearVerdicts" });
  setStatus("Videos will be checked again next time you open them.");
});

for (const k of JSONS) {
  $(k).addEventListener("input", validateJson);
  $(k).addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    e.preventDefault();
    e.target.setRangeText("  ", e.target.selectionStart, e.target.selectionEnd, "end");
  });
}

$("quiet-clear").addEventListener("click", () => {
  $("quiet-from").value = "";
  $("quiet-to").value = "";
});

// ---------- Jev test history ----------

async function renderHistory() {
  const { labHistory = [] } = await api.storage.local.get("labHistory");
  const list = $("history");
  list.replaceChildren();
  if (!labHistory.length) {
    list.append(el("p", "muted", "No test runs yet. Open a YouTube video and click the Productivo icon."));
    return;
  }
  for (const entry of labHistory) {
    const item = el("details", "run");
    const head = el("summary");
    head.append(el("div", "run-title", entry.title));
    const meta = el("div", "run-meta");
    meta.append(el("span", null, new Date(entry.t).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })));
    if (entry.rules) {
      const { block } = evaluateRules(entry.response.answers, entry.rules);
      meta.append(el("span", block ? "block" : "allow", block ? "would block" : "would allow"));
    }
    for (const [id, a] of Object.entries(entry.response.answers ?? {})) {
      const c = el("span");
      c.append(document.createTextNode(`${id}: `), el("b", null, summary(a)));
      meta.append(c);
    }
    head.append(meta);
    const body = el("div", "run-body");
    item.append(head, body);
    item.addEventListener("toggle", () => {
      if (!item.open || body.childElementCount) return;
      const result = el("div");
      renderResult(result, entry);
      body.append(el("div", "run-state", `State: “${entry.state}”`), result);
    });
    list.append(item);
  }
}

$("clear-history").addEventListener("click", async () => {
  await api.storage.local.set({ labHistory: [] });
  renderHistory();
});

// ---------- export ----------

$("export").addEventListener("click", async () => {
  const data = await api.storage.local.get(["stats", "verdicts", "settings"]);
  if (data.settings) delete data.settings.jevKey;
  const json = JSON.stringify(data);
  const out = $("export-out");
  out.value = json;
  out.hidden = false;
  out.focus();
  out.select();
  let copied = false;
  try {
    await navigator.clipboard.writeText(json);
    copied = true;
  } catch {
    copied = document.execCommand?.("copy") ?? false;
  }
  $("export").textContent = copied ? "Copied" : "Select all + copy below";
});

load();
renderHistory();
