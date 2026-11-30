import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const clientDir = path.join(projectDir, "dist", "client");
const serverEntry = path.join(projectDir, "dist", "server", "index.js");
const protectedDataDir = path.join(projectDir, "protected-data");
const outputDir = path.join(projectDir, "github-pages");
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

await mkdir(outputDir, { recursive: true });
for (const entry of await readdir(outputDir)) {
  if (entry !== ".git") {
    await rm(path.join(outputDir, entry), { recursive: true, force: true });
  }
}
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
  "./assets/",
  `${reviewerUrl}og.png`,
]) {
  if (!generatedHtml.includes(required)) {
    throw new Error(`Generated GitHub Pages HTML is missing ${required}`);
  }
}
if (generatedHtml.includes("github-reviewer-gate")) {
  throw new Error("Generated GitHub Pages HTML still contains the reviewer gate");
}
if (generatedHtml.includes("C:/Users/")) {
  throw new Error("Generated HTML still contains a local filesystem path");
}

console.log(outputDir);
