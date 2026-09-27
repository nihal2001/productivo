// Bundles the extension into extension/dist, which the Safari Xcode project points at.
import * as esbuild from "esbuild";
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";

const src = "extension/src";
const out = "extension/dist";
const watch = process.argv.includes("--watch");

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const options = {
  entryPoints: ["background", "content", "popup", "options", "blocked", "lab"].map((n) => `${src}/${n}.js`),
  outdir: out,
  bundle: true,
  format: "iife",
  target: ["safari16", "chrome120"],
  legalComments: "none",
  logLevel: "info",
};

for (const f of ["popup.html", "options.html", "blocked.html", "lab.html", "lab.css", "ui.css", "hide.css"]) cpSync(`${src}/${f}`, `${out}/${f}`);
cpSync("extension/manifest.json", `${out}/manifest.json`);
cpSync("extension/icons", `${out}/icons`, { recursive: true });

// Keep the Safari app's copy of the extension in sync.
const safariResources = "safari/Productivo/Productivo Extension/Resources";
const syncSafari = () => {
  if (!existsSync(safariResources)) return;
  rmSync(safariResources, { recursive: true, force: true });
  cpSync(out, safariResources, { recursive: true });
};

if (watch) {
  const ctx = await esbuild.context({
    ...options,
    plugins: [{ name: "sync-safari", setup: (b) => b.onEnd(syncSafari) }],
  });
  await ctx.watch();
} else {
  await esbuild.build(options);
  syncSafari();
}
