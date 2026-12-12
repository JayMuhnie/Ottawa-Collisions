// Team login for the whole site (Cloudflare Pages Function: functions/_middleware.js).
//
// Required settings in Cloudflare (Settings → Variables and Secrets, Production):
//   LOGIN_USERNAME   LOGIN_PASSWORD   SESSION_SECRET (a long random string)
// If any is missing the site shows a "not configured" page and nobody can log in, instead of
// silently falling back to a guessable default. After changing a setting, redeploy.

// How long a sign-in lasts, counted from the moment of signing in (using the app does not extend it).
export const SESSION_DAYS = 1;
const COOKIE = "session";
export const LOGOUT_PATH = "/logout";
const enc = new TextEncoder();

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, "0")).join("");
}

// Compare without leaking where the first difference is (hash both sides first so lengths match).
async function safeEqual(a, b) {
  const [ha, hb] = await Promise.all([hmacHex("cmp", String(a)), hmacHex("cmp", String(b))]);
  let diff = 0;
  for (let i = 0; i < ha.length; i++) diff |= ha.charCodeAt(i) ^ hb.charCodeAt(i);
  return diff === 0;
}

function getCookie(request, name) {
  const m = (request.headers.get("Cookie") || "").match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? m[1] : null;
}

// Cookie value: "<expiry-unix-seconds>.<hmac of expiry>". Can't be forged without SESSION_SECRET.
async function makeSession(secret) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
  return `${exp}.${await hmacHex(secret, String(exp))}`;
}

async function isValidSession(value, secret) {
  if (!value) return false;
  const [exp, sig] = value.split(".");
  if (!/^\d+$/.test(exp || "") || !sig) return false;
  if (Number(exp) < Math.floor(Date.now() / 1000)) return false;
  return safeEqual(sig, await hmacHex(secret, exp));
}

export async function onRequest(context) {
  const { request, env } = context;
  const { LOGIN_USERNAME, LOGIN_PASSWORD, SESSION_SECRET } = env;

  if (!LOGIN_USERNAME || !LOGIN_PASSWORD || !SESSION_SECRET || SESSION_SECRET.length < 16) {
    return page(
      "Login is not configured",
      "LOGIN_USERNAME, LOGIN_PASSWORD and SESSION_SECRET (at least 16 characters) must be set in Cloudflare Pages for this site, then redeploy.",
      "", 503
    );
  }

  // Log out: clear the cookie in this browser and go back to the sign-in page. POST only, so a link or a
  // browser prefetch can't sign anyone out by accident.
  if (new URL(request.url).pathname === LOGOUT_PATH && request.method === "POST") {
    return new Response(null, {
      status: 303,
      headers: {
        "Set-Cookie": `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`,
        "Location": "/",
        "Cache-Control": "no-store",
      },
    });
  }

  if (await isValidSession(getCookie(request, COOKIE), SESSION_SECRET)) {
    return context.next();
  }

  const url = new URL(request.url);

  if (request.method === "POST") {
    let username = "", password = "";
    try {
      const form = await request.formData();
      username = String(form.get("username") ?? "");
      password = String(form.get("password") ?? "");
    } catch { /* fall through to error */ }

    const okUser = await safeEqual(username, LOGIN_USERNAME);
    const okPass = await safeEqual(password, LOGIN_PASSWORD);
    if (okUser && okPass) {
      return new Response(null, {
        status: 303,
        headers: {
          "Set-Cookie": `${COOKIE}=${await makeSession(SESSION_SECRET)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`,
          "Location": safeReturnPath(url),
        },
      });
    }
    return page("Team sign-in", "", "Incorrect username or password.", 401);
  }

  // The app's data requests should get a clear error, not a login page they can't parse.
  if (url.pathname.startsWith("/api/")) {
    return new Response(JSON.stringify({ error: { message: "Not logged in. Reload the page and sign in." } }), {
      status: 401, headers: { "Content-Type": "application/json" },
    });
  }

  return page("Team sign-in", "", "", 200);
}

// After login, return to the page that was asked for (keeps a shared link's ?selection intact).
// Only a same-site path is ever used, so this can't be turned into an open redirect.
export function safeReturnPath(url) {
  const path = url.pathname;
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return "/";
  return path + url.search;
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

// The login page. It matches the app: the same brand, the same two colour themes (Graphite and teal dark,
// Sand and teal light) and the same fonts. Everything is inline (no outside fonts, scripts or images), so it
// works before anyone is signed in. The theme a visitor picked in the app is read from the browser, the same
// way index.html does it, so a Sand user also gets a light login page.
const FONT = "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif";
const PIN = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 11a3 3 0 1 0 6 0a3 3 0 0 0 -6 0"/><path d="M17.657 16.657l-4.243 4.243a2 2 0 0 1 -2.827 0l-4.244 -4.243a8 8 0 1 1 11.314 0z"/></svg>`;

export function page(title, notice, error, status) {
  const body = notice
    ? `<p class="notice">${esc(notice)}</p>`
    : `<p class="lead">Sign in to continue.</p>
      ${error ? `<div class="error" role="alert">${esc(error)}</div>` : ""}
      <label for="username">Username</label>
      <input id="username" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required autofocus />
      <label for="password">Password</label>
      <input id="password" name="password" type="password" autocomplete="current-password" required />
      <button type="submit">Sign in</button>`;
  return new Response(`<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Ottawa Collision Explorer</title>
<meta name="robots" content="noindex">
<script>try{var t=localStorage.getItem("ottawa-collisions-theme");if(t==="sand"||t==="light")document.documentElement.dataset.scheme="sand"}catch(e){}</script>
<style>
:root{--bg:#121417;--panel:#1a1d21;--text:#d7dde3;--strong:#eef2f5;--dim:#8b95a1;--field:rgba(255,255,255,0.04);--border:rgba(255,255,255,0.12);--accent:#2dd4bf;--on-accent:#04201c;--red:#e74c3c;--shadow:rgba(0,0,0,0.5);color-scheme:dark}
:root[data-scheme="sand"]{--bg:#f4efe5;--panel:#fcfaf5;--text:#25231f;--strong:#14130f;--dim:#6a655a;--field:#fff;--border:rgba(40,30,10,0.2);--accent:#0f766e;--on-accent:#fff;--red:#c0392b;--shadow:rgba(40,30,10,0.18);color-scheme:light}
*{box-sizing:border-box}
html,body{height:100%;margin:0}
body{background:var(--bg);color:var(--text);font-family:${FONT};display:flex;align-items:center;justify-content:center;padding:24px;
  background-image:radial-gradient(circle at 20% 15%,color-mix(in srgb,var(--accent) 10%,transparent),transparent 45%)}
.card{width:100%;max-width:360px;background:var(--panel);border:1px solid var(--border);border-top:3px solid var(--accent);border-radius:12px;padding:32px 30px 26px;box-shadow:0 20px 50px var(--shadow)}
.brand{display:flex;align-items:center;gap:12px;margin-bottom:22px}
.mark{width:40px;height:40px;border-radius:9px;background:var(--accent);color:var(--on-accent);display:flex;align-items:center;justify-content:center;flex-shrink:0}
h1{margin:0;font-size:20px;font-weight:400;color:var(--strong);line-height:1.15;letter-spacing:-0.01em}
h1 span{font-weight:600;color:var(--accent)}
.sub{font-size:11px;color:var(--dim);margin-top:3px}
h2{margin:0 0 4px;font-size:16px;color:var(--strong);font-weight:600}
.lead{margin:0 0 18px;font-size:13px;color:var(--dim)}
label{display:block;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:var(--dim);margin:0 0 6px}
input{display:block;width:100%;height:40px;padding:0 12px;margin-bottom:16px;font:inherit;font-size:14px;color:var(--strong);background:var(--field);border:1px solid var(--border);border-radius:7px;outline:none;transition:border-color .15s,box-shadow .15s}
input:focus{border-color:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 25%,transparent)}
button{width:100%;height:42px;margin-top:4px;font:inherit;font-size:13px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:var(--on-accent);background:var(--accent);border:0;border-radius:7px;cursor:pointer;transition:filter .15s}
button:hover{filter:brightness(1.08)}
button:focus-visible{outline:2px solid var(--strong);outline-offset:2px}
.error{font-size:13px;color:var(--red);background:color-mix(in srgb,var(--red) 10%,transparent);border:1px solid color-mix(in srgb,var(--red) 35%,transparent);border-radius:7px;padding:9px 12px;margin-bottom:16px}
.notice{margin:0;font-size:13px;line-height:1.6;color:var(--text)}
.foot{margin-top:20px;font-size:11px;color:var(--dim);text-align:center}
</style></head>
<body>
  <form class="card" method="POST">
    <div class="brand">
      <div class="mark">${PIN}</div>
      <div><h1>Ottawa <span>Collision Explorer</span></h1><div class="sub">City of Ottawa Open Data</div></div>
    </div>
    <h2>${esc(title)}</h2>
    ${body}
    <div class="foot">For team use. Ask the site owner for access.</div>
  </form>
</body></html>`, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}
