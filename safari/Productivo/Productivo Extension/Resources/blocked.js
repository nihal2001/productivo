(() => {
  // extension/src/blocked.js
  var api = globalThis.browser ?? globalThis.chrome;
  var params = new URLSearchParams(location.search);
  document.getElementById("reason").textContent = params.get("reason") || "This page is blocked.";
  document.getElementById("from").textContent = params.get("from") || "";
  async function closeTab() {
    const tab = await api.tabs.getCurrent();
    if (tab?.id != null) api.tabs.remove(tab.id);
    else window.close();
  }
  document.getElementById("back").addEventListener("click", () => {
    if (history.length > 1) history.back();
    else closeTab();
  });
  document.getElementById("close").addEventListener("click", closeTab);
})();
