import k562SgrnasCsv from "../protected-data/k562-sgrnas.csv?raw";
import k562SgrnasJson from "../protected-data/k562-sgrnas.json?raw";
import k562MaintenanceSgrnasCsv from "../protected-data/k562-sgrnas-maintenance.csv?raw";
import k562MaintenanceSgrnasJson from "../protected-data/k562-sgrnas-maintenance.json?raw";
import nih3t3GenesCsv from "../protected-data/nih3t3-lsd1-genes.csv?raw";
import nih3t3ShrnasCsv from "../protected-data/nih3t3-lsd1-shrnas.csv?raw";
import nih3t3Json from "../protected-data/nih3t3-lsd1.json?raw";
import screenQuantileCsv from "../protected-data/screen-data-quantile.csv?raw";
import screenQuantileJson from "../protected-data/screen-data-quantile.json?raw";
import screenMaintenanceQuantileCsv from "../protected-data/screen-data-maintenance-quantile.csv?raw";
import screenMaintenanceQuantileJson from "../protected-data/screen-data-maintenance-quantile.json?raw";
import screenCsv from "../protected-data/screen-data.csv?raw";
import screenJson from "../protected-data/screen-data.json?raw";

const protectedFiles = new Map<
  string,
  { body: string; contentType: string }
>([
  [
    "/reviewer-data/k562-sgrnas.csv",
    { body: k562SgrnasCsv, contentType: "text/csv; charset=utf-8" },
  ],
  [
    "/reviewer-data/k562-sgrnas.json",
    { body: k562SgrnasJson, contentType: "application/json; charset=utf-8" },
  ],
  [
    "/reviewer-data/k562-sgrnas-maintenance.csv",
    {
      body: k562MaintenanceSgrnasCsv,
      contentType: "text/csv; charset=utf-8",
    },
  ],
  [
    "/reviewer-data/k562-sgrnas-maintenance.json",
    {
      body: k562MaintenanceSgrnasJson,
      contentType: "application/json; charset=utf-8",
    },
  ],
  [
    "/reviewer-data/nih3t3-lsd1-genes.csv",
    { body: nih3t3GenesCsv, contentType: "text/csv; charset=utf-8" },
  ],
  [
    "/reviewer-data/nih3t3-lsd1-shrnas.csv",
    { body: nih3t3ShrnasCsv, contentType: "text/csv; charset=utf-8" },
  ],
  [
    "/reviewer-data/nih3t3-lsd1.json",
    { body: nih3t3Json, contentType: "application/json; charset=utf-8" },
  ],
  [
    "/reviewer-data/screen-data-quantile.csv",
    { body: screenQuantileCsv, contentType: "text/csv; charset=utf-8" },
  ],
  [
    "/reviewer-data/screen-data-quantile.json",
    { body: screenQuantileJson, contentType: "application/json; charset=utf-8" },
  ],
  [
    "/reviewer-data/screen-data-maintenance-quantile.csv",
    {
      body: screenMaintenanceQuantileCsv,
      contentType: "text/csv; charset=utf-8",
    },
  ],
  [
    "/reviewer-data/screen-data-maintenance-quantile.json",
    {
      body: screenMaintenanceQuantileJson,
      contentType: "application/json; charset=utf-8",
    },
  ],
  [
    "/reviewer-data/screen-data.csv",
    { body: screenCsv, contentType: "text/csv; charset=utf-8" },
  ],
  [
    "/reviewer-data/screen-data.json",
    { body: screenJson, contentType: "application/json; charset=utf-8" },
  ],
]);

export function serveProtectedData(request: Request) {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const file = protectedFiles.get(new URL(request.url).pathname);
  if (!file) return null;
  return new Response(request.method === "HEAD" ? null : file.body, {
    headers: {
      "cache-control": "private, no-store",
      "content-type": file.contentType,
      "x-content-type-options": "nosniff",
    },
  });
}
