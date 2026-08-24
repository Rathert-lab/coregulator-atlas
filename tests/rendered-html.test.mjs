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
  const deniedMaintenanceData = await fetchWorker(
    new Request(
      "http://localhost/reviewer-data/screen-data-maintenance-quantile.json",
    ),
  );
  assert.equal(deniedMaintenanceData.status, 401);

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

test("persists and reports authenticated page accesses", async () => {
  let totalCount = 40;
  const DB = {
    prepare(sql) {
      return {
        async run() {
          return { success: true };
        },
        async first() {
          if (sql.includes("INSERT INTO page_metrics")) totalCount += 1;
          return { total_count: totalCount };
        },
      };
    },
  };
  const counted = await fetchWorker(
    new Request("http://localhost/reviewer-access-count", { method: "POST" }),
    { PUBLIC_RELEASE: "true", DB },
  );
  assert.equal(counted.status, 200);
  assert.deepEqual(await counted.json(), { count: 41 });

  const reported = await fetchWorker(
    new Request("http://localhost/reviewer-access-count"),
    { PUBLIC_RELEASE: "true", DB },
  );
  assert.deepEqual(await reported.json(), { count: 41 });
});

test("ships establishment and maintenance quantile and guide-pair datasets", async () => {
  const [
    page,
    worker,
    publicPlaceholder,
    geneJson,
    sgrnaJson,
    maintenanceGeneJson,
    maintenanceSgrnaJson,
  ] =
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
    readFile(
      new URL(
        "../protected-data/screen-data-maintenance-quantile.json",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../protected-data/k562-sgrnas-maintenance.json",
        import.meta.url,
      ),
      "utf8",
    ),
    ]);
  const geneData = JSON.parse(geneJson);
  const sgrnaData = JSON.parse(sgrnaJson);
  const maintenanceGeneData = JSON.parse(maintenanceGeneJson);
  const maintenanceSgrnaData = JSON.parse(maintenanceSgrnaJson);

  assert.equal(geneData.metadata.analysisMethod, "quantile-normalized");
  assert.equal(geneData.metadata.hasPValues, true);
  assert.equal(geneData.metadata.geneCount, 1136);
  assert.equal(geneData.metadata.scoreCount, 5680);
  assert.equal(sgrnaData.metadata.sgrnaCount, 3709);
  assert.equal(sgrnaData.metadata.completeGuidePairCount, 3709);
  assert.equal(sgrnaData.metadata.sourceLibraryWorkbook, "library_new.xlsx");
  assert.equal(maintenanceGeneData.metadata.screenPhase, "maintenance");
  assert.deepEqual(maintenanceGeneData.metadata.effectors, ["CBX3", "KRAB"]);
  assert.equal(maintenanceGeneData.metadata.geneCount, 1146);
  assert.equal(maintenanceGeneData.metadata.scoreCount, 2292);
  assert.equal(maintenanceSgrnaData.metadata.screenPhase, "maintenance");
  assert.deepEqual(maintenanceSgrnaData.metadata.effectors, ["CBX3", "KRAB"]);
  assert.equal(maintenanceSgrnaData.metadata.sgrnaCount, 3709);
  assert.equal(maintenanceSgrnaData.metadata.completeGuidePairCount, 3709);
  const cbx3Distribution = maintenanceGeneData.genes
    .map((record) => record.scores.CBX3)
    .sort((a, b) => a - b);
  const krabDistribution = maintenanceGeneData.genes
    .map((record) => record.scores.KRAB)
    .sort((a, b) => a - b);
  assert.deepEqual(cbx3Distribution, krabDistribution);
  assert.match(publicPlaceholder, /Reviewer authentication required/);
  assert.doesNotMatch(publicPlaceholder, /completeGuidePairCount/);
  assert.match(page, /CRISPRi guide/);
  assert.match(page, /CRISPRko guide/);
  assert.doesNotMatch(page, /Maximum two-sided p-value/i);
  assert.match(page, /Reset explorer/);
  assert.match(page, /All screened genes/);
  assert.match(page, /Zoom in network/);
  assert.match(page, /Impressum/);
  assert.match(page, /page accesses/);
  assert.match(page, /reviewer-access-count/);
  assert.match(page, /Genes in network/);
  assert.match(page, /Sets which genes enter the Top N view/);
  assert.match(page, /Gene-node\s*\n\s*size reflects its strongest absolute score/);
  assert.match(page, /role="columnheader">Gene/);
  assert.match(page, /role="columnheader">Score/);
  assert.match(page, /role="columnheader">Effector/);
  assert.match(page, /role="columnheader">DepMap/);
  assert.match(page, /Establishment/);
  assert.match(page, /Maintenance/);
  assert.match(page, /screen-data-maintenance-quantile\.json/);
  assert.match(page, /k562-sgrnas-maintenance\.json/);
  assert.match(page, /visibleTopHits\.map/);
  assert.match(worker, /REVIEWER_PASSWORD/);
  assert.doesNotMatch(page, /["']test-password["']/);
  assert.doesNotMatch(worker, /["']test-password["']/);
  assert.doesNotMatch(page, /visibleTopHits\.slice/);
  assert.doesNotMatch(page, /Expanded unique hit limit/);
  assert.doesNotMatch(page, /Original LFC analysis/);
});
