import { createHash } from "node:crypto";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const clientDir = path.join(projectDir, "dist", "client");
const serverEntry = path.join(projectDir, "dist", "server", "index.js");
const protectedDataDir = path.join(projectDir, "protected-data");
const outputDir = path.join(projectDir, "github-pages");
const password = process.env.GITHUB_REVIEWER_PASSWORD;

if (!password) {
  throw new Error("GITHUB_REVIEWER_PASSWORD is required");
}

const passwordHash = createHash("sha256").update(password).digest("hex");
const reviewerUrl = "https://rathert-lab.github.io/coregulator-atlas-reviewer/";
const workerUrl = pathToFileURL(serverEntry);
workerUrl.searchParams.set("github-pages", `${Date.now()}`);
const { default: worker } = await import(workerUrl.href);

const response = await worker.fetch(
  new Request("https://rathert-lab.github.io/"),
  {
    ASSETS: {
      fetch: async () => new Response("Not found", { status: 404 }),
    },
    PUBLIC_RELEASE: "true",
    REVIEWER_PASSWORD: "static-export-placeholder",
    REVIEWER_SESSION_SECRET: "static-export-placeholder",
  },
  {
    waitUntil() {},
    passThroughOnException() {},
  },
);

if (!response.ok) {
  throw new Error(`Static render failed with HTTP ${response.status}`);
}

let html = await response.text();
html = html
  .replaceAll("/assets/", "./assets/")
  .replaceAll("http://localhost:3000/og.png", `${reviewerUrl}og.png`)
  .replace(
    /C:\/[^)"']*?\/\.vinext\/fonts\/(geist(?:-mono)?-[^/]+)\/([^)"']+\.woff2)/g,
    "./assets/_vinext_fonts/$1/$2",
  );

const gateHead = `
<style id="github-reviewer-gate-style">
  html.github-reviewer-locked body { overflow: hidden; }
  #github-reviewer-gate { align-items: center; background: #10252b; color: #f4f1e9; display: flex; inset: 0; justify-content: center; padding: 28px; position: fixed; visibility: visible; z-index: 2147483647; }
  #github-reviewer-gate * { box-sizing: border-box; }
  #github-reviewer-gate section { max-width: 620px; width: 100%; }
  #github-reviewer-gate .gate-brand { align-items: center; display: flex; font: 600 13px Arial, sans-serif; gap: 12px; letter-spacing: .08em; margin-bottom: 72px; text-transform: uppercase; }
  #github-reviewer-gate .gate-mark { align-items: center; background: #f4f1e9; border-radius: 50%; color: #10252b; display: flex; height: 42px; justify-content: center; width: 42px; }
  #github-reviewer-gate .gate-eyebrow { color: rgba(255,255,255,.52); font: 11px monospace; letter-spacing: .12em; margin: 0 0 18px; text-transform: uppercase; }
  #github-reviewer-gate h1 { font: 440 clamp(48px, 7vw, 84px)/.95 Arial, sans-serif; letter-spacing: -.06em; margin: 0; }
  #github-reviewer-gate h1 em { color: #ff8a72; font-family: Georgia, serif; font-weight: 400; }
  #github-reviewer-gate .gate-copy { color: rgba(255,255,255,.64); font: 15px/1.65 Arial, sans-serif; margin: 26px 0 24px; max-width: 520px; }
  #github-reviewer-gate form { display: flex; max-width: 520px; }
  #github-reviewer-gate input { background: rgba(255,255,255,.07); border: 1px solid rgba(255,255,255,.24); border-right: 0; color: #fff; font: 15px Arial, sans-serif; min-width: 0; padding: 14px; width: 100%; }
  #github-reviewer-gate button { background: #f4f1e9; border: 1px solid #f4f1e9; color: #14272d; cursor: pointer; font: 600 11px Arial, sans-serif; padding: 0 20px; text-transform: uppercase; }
  #github-reviewer-gate .gate-error { color: #ff8a72; font: 11px Arial, sans-serif; margin: 10px 0 0; min-height: 16px; }
  html.github-reviewer-locked body > *:not(#github-reviewer-gate) { visibility: hidden; }
</style>
<script>
  (() => {
    const key = "coregulator-atlas-reviewer-access";
    const expected = "${passwordHash}";
    if (sessionStorage.getItem(key) !== expected) {
      document.documentElement.classList.add("github-reviewer-locked");
    }
    window.__COREGULATOR_REVIEWER_GATE__ = { key, expected };
  })();
</script>`;

const gateBody = `
<script>
  (() => {
    const gate = window.__COREGULATOR_REVIEWER_GATE__;
    if (!document.documentElement.classList.contains("github-reviewer-locked")) return;
    const overlay = document.createElement("div");
    overlay.id = "github-reviewer-gate";
    overlay.innerHTML = '<section><div class="gate-brand"><span class="gate-mark">CA</span><span>Coregulator Atlas</span></div><p class="gate-eyebrow">Restricted manuscript preview</p><h1>Reviewer <em>access.</em></h1><p class="gate-copy">Enter the password supplied with the manuscript to explore the interactive screening data.</p><form><input type="password" name="password" autocomplete="current-password" aria-label="Reviewer password" placeholder="Password" required><button type="submit">Enter atlas</button></form><p class="gate-error" role="alert"></p></section>';
    document.body.append(overlay);
    const form = overlay.querySelector("form");
    const input = overlay.querySelector("input");
    const error = overlay.querySelector(".gate-error");
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const bytes = new TextEncoder().encode(input.value);
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const supplied = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
      if (supplied !== gate.expected) {
        error.textContent = "Incorrect password. Please try again.";
        input.select();
        return;
      }
      sessionStorage.setItem(gate.key, gate.expected);
      document.documentElement.classList.remove("github-reviewer-locked");
      overlay.remove();
    });
    input.focus();
  })();
</script>`;

html = html
  .replace("</head>", `${gateHead}</head>`)
  .replace("</body>", `${gateBody}</body>`);

await rm(outputDir, { recursive: true, force: true });
await mkdir(outputDir, { recursive: true });
await cp(clientDir, outputDir, { recursive: true });
await rm(path.join(outputDir, "data"), { recursive: true, force: true });
await cp(protectedDataDir, path.join(outputDir, "reviewer-data"), {
  recursive: true,
});
await writeFile(path.join(outputDir, "index.html"), html, "utf8");
await writeFile(path.join(outputDir, "404.html"), html, "utf8");
await writeFile(path.join(outputDir, ".nojekyll"), "", "utf8");

const generatedHtml = await readFile(path.join(outputDir, "index.html"), "utf8");
for (const required of [
  "github-reviewer-gate",
  "./assets/",
  `${reviewerUrl}og.png`,
]) {
  if (!generatedHtml.includes(required)) {
    throw new Error(`Generated GitHub Pages HTML is missing ${required}`);
  }
}
if (generatedHtml.includes("C:/Users/")) {
  throw new Error("Generated HTML still contains a local filesystem path");
}

console.log(outputDir);
