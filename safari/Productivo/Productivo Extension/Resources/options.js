(() => {
  // extension/src/options.js
  var api = globalThis.browser ?? globalThis.chrome;
  var LISTS = ["blockedChannels", "allowedChannels", "blockedKeywords"];
  var BOOLS = ["llmEnabled", "allowSubscriptionsFeed"];
  var NUMS = ["dailyReelLimit", "minVideoSeconds"];
  var TEXTS = ["apiKey", "model", "policyNotes"];
  var LABELS = {
    llmEnabled: "Claude video check",
    apiKey: "API key",
    policyNotes: "Your own rules",
    blockedChannels: "Blocked channels",
    allowedChannels: "Always-allowed channels",
    blockedKeywords: "Blocked keywords",
    allowSubscriptionsFeed: "Subscriptions feed",
    dailyReelLimit: "Daily reel limit",
    minVideoSeconds: "Minimum video length"
  };
  var $ = (id) => document.getElementById(id);
  var current;
  function fill(settings) {
    for (const k of LISTS) $(k).value = settings[k].join("\n");
    for (const k of BOOLS) $(k).checked = settings[k];
    for (const k of NUMS) $(k).value = settings[k];
    for (const k of TEXTS) $(k).value = settings[k];
  }
  function read() {
    const out = {};
    for (const k of LISTS) out[k] = $(k).value.split("\n").map((s) => s.trim()).filter(Boolean);
    for (const k of BOOLS) out[k] = $(k).checked;
    for (const k of NUMS) out[k] = Math.max(0, parseInt($(k).value, 10) || 0);
    for (const k of TEXTS) out[k] = $(k).value.trim();
    return out;
  }
  function showPending(pending) {
    $("pending").hidden = !pending;
    if (!pending) return;
    $("pending-when").textContent = `Applies ${new Date(pending.applyAt).toLocaleString()}.`;
    const list = $("pending-list");
    list.replaceChildren(
      ...Object.keys(pending.changes).map((k) => {
        const li = document.createElement("li");
        li.textContent = LABELS[k] ?? k;
        return li;
      })
    );
  }
  async function load() {
    const { settings, pending } = await api.runtime.sendMessage({ type: "getState" });
    current = settings;
    fill({ ...settings, ...pending?.changes ?? {} });
    showPending(pending);
  }
  $("save").addEventListener("click", async () => {
    const { pending } = await api.runtime.sendMessage({ type: "saveSettings", settings: read() });
    await load();
    $("status").textContent = pending ? "Saved. Some changes wait 24 hours." : "Saved.";
  });
  $("cancel-pending").addEventListener("click", async () => {
    await api.runtime.sendMessage({ type: "saveSettings", settings: current });
    await load();
    $("status").textContent = "Pending changes cancelled.";
  });
  $("clear-cache").addEventListener("click", async () => {
    await api.runtime.sendMessage({ type: "clearVerdicts" });
    $("status").textContent = "Videos will be checked again next time you open them.";
  });
  load();
})();
