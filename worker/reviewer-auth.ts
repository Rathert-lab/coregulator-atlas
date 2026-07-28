const SESSION_COOKIE = "coregulator_atlas_reviewer";
const SESSION_DURATION_SECONDS = 60 * 60 * 24;

export interface ReviewerAuthEnv {
  PUBLIC_RELEASE?: string;
  REVIEWER_PASSWORD?: string;
  REVIEWER_SESSION_SECRET?: string;
}

function encodeBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function constantTimeEqual(left: string, right: string) {
  const maximumLength = Math.max(left.length, right.length);
  let difference = left.length ^ right.length;
  for (let index = 0; index < maximumLength; index += 1) {
    difference |=
      (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  }
  return difference === 0;
}

async function digest(value: string) {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return encodeBase64Url(new Uint8Array(hash));
}

async function sign(secret: string, payload: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payload),
  );
  return encodeBase64Url(new Uint8Array(signature));
}

async function createSession(secret: string) {
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_DURATION_SECONDS;
  return `${expiresAt}.${await sign(secret, String(expiresAt))}`;
}

async function isValidSession(token: string | undefined, secret: string) {
  if (!token) return false;
  const [expiresAtText, suppliedSignature, extra] = token.split(".");
  if (!expiresAtText || !suppliedSignature || extra) return false;
  const expiresAt = Number(expiresAtText);
  if (!Number.isInteger(expiresAt) || expiresAt <= Date.now() / 1000) {
    return false;
  }
  const expectedSignature = await sign(secret, expiresAtText);
  return constantTimeEqual(suppliedSignature, expectedSignature);
}

function cookieValue(request: Request) {
  const cookieHeader = request.headers.get("cookie") ?? "";
  for (const cookie of cookieHeader.split(";")) {
    const [name, ...valueParts] = cookie.trim().split("=");
    if (name === SESSION_COOKIE) return valueParts.join("=");
  }
  return undefined;
}

function page(error = false) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex, nofollow, noarchive">
    <title>Reviewer access | Coregulator Atlas</title>
    <style>
      :root{color-scheme:dark;font-family:Arial,sans-serif;background:#10252b;color:#eef1ed}
      *{box-sizing:border-box}body{margin:0}main{align-items:center;background:radial-gradient(circle at 80% 18%,rgba(58,154,177,.24),transparent 28%),radial-gradient(circle at 12% 82%,rgba(179,136,188,.2),transparent 30%),#10252b;display:flex;justify-content:center;min-height:100vh;overflow:hidden;padding:34px;position:relative}
      main:before,main:after{border:1px solid rgba(117,191,255,.18);border-radius:50%;content:"";height:420px;position:absolute;width:420px}main:before{right:-190px;top:-210px}main:after{bottom:-260px;left:-170px}
      section{max-width:680px;position:relative;width:100%;z-index:1}.brand{align-items:center;display:flex;font-size:12px;gap:12px;letter-spacing:.08em;margin-bottom:80px;text-transform:uppercase}.mark{align-items:center;background:#f4f1e9;border-radius:50%;color:#10252b;display:flex;font-size:12px;height:42px;justify-content:center;width:42px}
      .eyebrow{color:rgba(255,255,255,.48);font-family:monospace;font-size:10px;letter-spacing:.12em;margin:0 0 18px;text-transform:uppercase}h1{font-size:clamp(52px,7vw,92px);font-weight:440;letter-spacing:-.065em;line-height:.93;margin:0}h1 em{color:#ff8a72;font-family:Georgia,serif;font-weight:400}
      .copy{color:rgba(255,255,255,.55);font-size:13px;line-height:1.65;margin:28px 0 24px;max-width:500px}form{max-width:500px}label{color:rgba(255,255,255,.46);display:block;font-family:monospace;font-size:8px;letter-spacing:.12em;margin-bottom:8px;text-transform:uppercase}.field{display:flex}input{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.2);border-right:0;color:#fff;min-width:0;padding:14px;width:100%}button{background:#f4f1e9;border:1px solid #f4f1e9;color:#14272d;cursor:pointer;flex:0 0 auto;font-size:10px;padding:0 18px}.error{color:#ff8a72;font-size:10px;margin:10px 0 0}.note{color:rgba(255,255,255,.28);display:block;font-size:8px;letter-spacing:.08em;margin-top:22px;text-transform:uppercase}
      @media(max-width:600px){main{padding:24px}.brand{margin-bottom:52px}.field{display:block}input{border-right:1px solid rgba(255,255,255,.2)}button{margin-top:8px;padding:13px 16px;width:100%}}
    </style>
  </head>
  <body>
    <main>
      <section>
        <div class="brand"><span class="mark">CA</span><span>Coregulator Atlas</span></div>
        <p class="eyebrow">Reviewer access</p>
        <h1>Explore the circuitry<br>behind <em>gene control.</em></h1>
        <p class="copy">Enter the reviewer password to access the interactive dependency network and guide-level screening data.</p>
        <form method="post" action="/reviewer-login">
          <label for="reviewer-password">Password</label>
          <div class="field">
            <input id="reviewer-password" name="password" type="password" autocomplete="current-password" autofocus required>
            <button type="submit">Enter atlas →</button>
          </div>
          ${error ? '<p class="error" role="alert">The password is not correct. Please try again.</p>' : ""}
        </form>
        <small class="note">Restricted preview for manuscript review.</small>
      </section>
    </main>
  </body>
</html>`;
}

function htmlResponse(body: string, status = 200, headers?: HeadersInit) {
  return new Response(body, {
    status,
    headers: {
      "cache-control": "no-store",
      "content-security-policy":
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      "content-type": "text/html; charset=utf-8",
      "x-content-type-options": "nosniff",
      ...headers,
    },
  });
}

export async function enforceReviewerAccess(
  request: Request,
  env: ReviewerAuthEnv,
): Promise<Response | null> {
  if (env.PUBLIC_RELEASE === "true") return null;

  const password = env.REVIEWER_PASSWORD;
  const sessionSecret = env.REVIEWER_SESSION_SECRET;
  if (!password || !sessionSecret) {
    return new Response("Reviewer access is not configured.", {
      status: 503,
      headers: { "cache-control": "no-store" },
    });
  }

  const url = new URL(request.url);
  if (url.pathname === "/reviewer-login" && request.method === "POST") {
    const form = await request.formData();
    const suppliedPassword = String(form.get("password") ?? "");
    const [suppliedDigest, expectedDigest] = await Promise.all([
      digest(suppliedPassword),
      digest(password),
    ]);
    if (!constantTimeEqual(suppliedDigest, expectedDigest)) {
      return htmlResponse(page(true), 401);
    }
    const secure = url.protocol === "https:" ? "; Secure" : "";
    return new Response(null, {
      status: 303,
      headers: {
        "cache-control": "no-store",
        location: "/",
        "set-cookie": `${SESSION_COOKIE}=${await createSession(sessionSecret)}; HttpOnly${secure}; SameSite=Strict; Path=/; Max-Age=${SESSION_DURATION_SECONDS}`,
      },
    });
  }

  if (url.pathname === "/reviewer-logout" && request.method === "POST") {
    const secure = url.protocol === "https:" ? "; Secure" : "";
    return new Response(null, {
      status: 303,
      headers: {
        "cache-control": "no-store",
        location: "/",
        "set-cookie": `${SESSION_COOKIE}=; HttpOnly${secure}; SameSite=Strict; Path=/; Max-Age=0`,
      },
    });
  }

  if (await isValidSession(cookieValue(request), sessionSecret)) return null;

  const acceptsHtml = request.headers.get("accept")?.includes("text/html");
  if (request.method === "GET" && (url.pathname === "/" || acceptsHtml)) {
    return htmlResponse(page());
  }
  return new Response("Reviewer access required.", {
    status: 401,
    headers: {
      "cache-control": "no-store",
      "content-type": "text/plain; charset=utf-8",
      "x-content-type-options": "nosniff",
    },
  });
}
