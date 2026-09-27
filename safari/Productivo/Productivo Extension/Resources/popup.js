(() => {
  // extension/src/popup.js
  var api = globalThis.browser ?? globalThis.chrome;
  async function render() {
    const { settings, stats, today } = await api.runtime.sendMessage({ type: "getState" });
    const day = stats[today] ?? { blocked: {}, videosBlocked: 0, reels: 0, log: [] };
    const pages = Object.values(day.blocked).reduce((a, b) => a + b, 0);
    document.getElementById("s-blocked").textContent = pages;
    document.getElementById("s-videos").textContent = day.videosBlocked;
    document.getElementById("s-reels").textContent = `${day.reels}/${settings.dailyReelLimit}`;
    const log = document.getElementById("log");
    log.replaceChildren();
    const entries = day.log.slice(-10).reverse();
    if (!entries.length) {
      const li = document.createElement("li");
      li.className = "muted";
      li.textContent = "Nothing yet today.";
      log.append(li);
    }
    for (const e of entries) {
      const li = document.createElement("li");
      const what = document.createElement("div");
      what.className = "what";
      const tag = document.createElement("span");
      tag.className = `tag ${e.verdict}`;
      tag.textContent = e.verdict === "block" ? "BLOCKED" : "ALLOWED";
      what.append(tag, document.createTextNode(e.what));
      const why = document.createElement("div");
      why.className = "why";
      why.textContent = e.reason + (e.source === "claude" ? " (Claude)" : "");
      li.append(what, why);
      log.append(li);
    }
  }
  async function channelButton() {
    const [tab] = await api.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url) return;
    const url = new URL(tab.url);
    const videoId = /youtube\.com$/.test(url.hostname) && url.pathname === "/watch" && url.searchParams.get("v");
    if (!videoId) return;
    const test = document.getElementById("jev-test");
    test.hidden = false;
    test.addEventListener("click", async () => {
      await api.runtime.sendMessage({ type: "openLab", videoId });
      window.close();
    });
    const info = await api.runtime.sendMessage({ type: "videoInfo", videoId });
    if (!info?.channelId) return;
    const btn = document.getElementById("block-channel");
    btn.textContent = `Block channel \u201C${info.channel}\u201D`;
    document.getElementById("channel").hidden = false;
    btn.addEventListener("click", async () => {
      await api.runtime.sendMessage({ type: "blockChannel", channelId: info.channelId });
      await api.tabs.reload(tab.id);
      window.close();
    });
  }
  document.getElementById("open-lab").addEventListener("click", async () => {
    await api.runtime.sendMessage({ type: "openLab" });
    window.close();
  });
  render();
  channelButton();
})();
