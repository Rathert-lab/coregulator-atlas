import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function fetchWorker(request, environment = {}) {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    request,
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
      REVIEWER_PASSWORD: "test-password",
      REVIEWER_SESSION_SECRET: "test-session-secret",
      ...environment,
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("server-renders Coregulator Atlas metadata and reviewer gate", async () => {
  const response = await fetchWorker(
    new Request("http://localhost/", {
      headers: { accept: "text/html" },
    }),
  );
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>Reviewer access \| Coregulator Atlas<\/title>/i);
  assert.match(html, /Reviewer access/i);
  assert.match(html, /Restricted preview for manuscript review/i);
  assert.doesNotMatch(html, /codex-preview/);
});

test("requires the server-side password before serving the atlas or data", async () => {
  const deniedData = await fetchWorker(
    new Request("http://localhost/reviewer-data/k562-sgrnas.json"),
  );
  assert.equal(deniedData.status, 401);

  const invalidLogin = await fetchWorker(
    new Request("http://localhost/reviewer-login", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "password=wrong",
    }),
  );
  assert.equal(invalidLogin.status, 401);
  assert.equal(invalidLogin.headers.get("set-cookie"), null);

  const login = await fetchWorker(
    new Request("http://localhost/reviewer-login", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "password=test-password",
    }),
  );
  assert.equal(login.status, 303);
  const cookie = login.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  assert.match(login.headers.get("set-cookie") ?? "", /HttpOnly/i);
  assert.match(login.headers.get("set-cookie") ?? "", /SameSite=Strict/i);

  const atlas = await fetchWorker(
    new Request("http://localhost/", {
      headers: { accept: "text/html", cookie },
    }),
  );
  assert.equal(atlas.status, 200);
  const html = await atlas.text();
  assert.match(
    html,
    /<title>Coregulator Atlas \| Transcriptional Effector Screen<\/title>/i,
  );
  assert.match(html, /Explore 5,680 influence scores/);
  assert.match(html, /Loading(?:\s|<!--.*?-->)+K562 panel/i);

  const protectedData = await fetchWorker(
    new Request("http://localhost/reviewer-data/k562-sgrnas.json", {
      headers: { accept: "application/json", cookie },
    }),
  );
  assert.equal(protectedData.status, 200);
  assert.equal((await protectedData.json()).metadata.sgrnaCount, 3709);
});

test("supports an explicit public-release switch after acceptance", async () => {
  const atlas = await fetchWorker(
    new Request("http://localhost/", {
      headers: { accept: "text/html" },
    }),
    { PUBLIC_RELEASE: "true" },
  );
  assert.equal(atlas.status, 200);
  assert.match(await atlas.text(), /Loading(?:\s|<!--.*?-->)+K562 panel/i);
});

test("ships the replacement quantile and guide-pair datasets", async () => {
  const [page, worker, publicPlaceholder, geneJson, sgrnaJson] =
    await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../worker/reviewer-auth.ts", import.meta.url), "utf8"),
    readFile(
      new URL("../public/data/k562-sgrnas.json", import.meta.url),
      "utf8",
    ),
    readFile(
      new URL("../protected-data/screen-data-quantile.json", import.meta.url),
      "utf8",
    ),
    readFile(
      new URL("../protected-data/k562-sgrnas.json", import.meta.url),
      "utf8",
    ),
    ]);
  const geneData = JSON.parse(geneJson);
  const sgrnaData = JSON.parse(sgrnaJson);

  assert.equal(geneData.metadata.analysisMethod, "quantile-normalized");
  assert.equal(geneData.metadata.hasPValues, true);
  assert.equal(geneData.metadata.geneCount, 1136);
  assert.equal(geneData.metadata.scoreCount, 5680);
  assert.equal(sgrnaData.metadata.sgrnaCount, 3709);
  assert.equal(sgrnaData.metadata.completeGuidePairCount, 3709);
  assert.equal(sgrnaData.metadata.sourceLibraryWorkbook, "library_new.xlsx");
  assert.match(publicPlaceholder, /Reviewer authentication required/);
  assert.doesNotMatch(publicPlaceholder, /completeGuidePairCount/);
  assert.match(page, /CRISPRi guide/);
  assert.match(page, /CRISPRko guide/);
  assert.match(page, /two-sided p-values/i);
  assert.match(page, /Reset explorer/);
  assert.match(page, /Genes in network/);
  assert.match(page, /visibleTopHits\.map/);
  assert.match(worker, /REVIEWER_PASSWORD/);
  assert.doesNotMatch(page, /["']test-password["']/);
  assert.doesNotMatch(worker, /["']test-password["']/);
  assert.doesNotMatch(page, /visibleTopHits\.slice/);
  assert.doesNotMatch(page, /Expanded unique hit limit/);
  assert.doesNotMatch(page, /Original LFC analysis/);
});
