/** Cloudflare Worker entry point for the vinext-starter template. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";
import {
  enforceReviewerAccess,
  type ReviewerAuthEnv,
} from "./reviewer-auth";
import { serveProtectedData } from "./protected-data";

interface Env extends ReviewerAuthEnv {
  ASSETS: Fetcher;
  DB: D1Database;
  IMAGES: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

async function serveAccessCount(request: Request, env: Env) {
  const url = new URL(request.url);
  if (url.pathname !== "/reviewer-access-count") return null;
  if (request.method !== "POST" && request.method !== "GET") {
    return new Response("Method not allowed", { status: 405 });
  }

  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS page_metrics (
      key TEXT PRIMARY KEY NOT NULL,
      total_count INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    )`,
  ).run();

  if (request.method === "POST") {
    const result = await env.DB.prepare(
      `INSERT INTO page_metrics (key, total_count, updated_at)
       VALUES ('atlas-page-accesses', 1, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET
         total_count = total_count + 1,
         updated_at = datetime('now')
       RETURNING total_count`,
    ).first<{ total_count: number }>();
    return Response.json(
      { count: result?.total_count ?? 1 },
      { headers: { "cache-control": "private, no-store" } },
    );
  }

  const result = await env.DB.prepare(
    "SELECT total_count FROM page_metrics WHERE key = 'atlas-page-accesses'",
  ).first<{ total_count: number }>();
  return Response.json(
    { count: result?.total_count ?? 0 },
    { headers: { "cache-control": "private, no-store" } },
  );
}

// Image security config. SVG sources with .svg extension auto-skip the
// optimization endpoint on the client side (served directly, no proxy).
// To route SVGs through the optimizer (with security headers), set
// dangerouslyAllowSVG: true in next.config.js and uncomment below:
// const imageConfig: ImageConfig = { dangerouslyAllowSVG: true };

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const accessResponse = await enforceReviewerAccess(request, env);
    if (accessResponse) return accessResponse;
    const accessCountResponse = await serveAccessCount(request, env);
    if (accessCountResponse) return accessCountResponse;
    const protectedDataResponse = serveProtectedData(request);
    if (protectedDataResponse) return protectedDataResponse;

    if (url.pathname === "/_vinext/image") {
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      return handleImageOptimization(request, {
        fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))),
        transformImage: async (body, { width, format, quality }) => {
          const result = await env.IMAGES.input(body).transform(width > 0 ? { width } : {}).output({ format, quality });
          return result.response();
        },
      }, allowedWidths);
    }

    return handler.fetch(request, env, ctx);
  },
};

export default worker;
