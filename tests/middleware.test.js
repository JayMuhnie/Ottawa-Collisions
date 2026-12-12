import { describe, it, expect } from "vitest";
import { safeReturnPath } from "../functions/_middleware.js";
const u = (s) => new URL(s, "https://x.pages.dev");
describe("post-login return path", () => {
  it("keeps a shared link's query string", () => {
    expect(safeReturnPath(u("/?m=radius&c=45.4,-75.7&r=250"))).toBe("/?m=radius&c=45.4,-75.7&r=250");
  });
  it("plain visit goes to /", () => expect(safeReturnPath(u("/"))).toBe("/"));
  it("never produces an off-site redirect", () => {
    expect(safeReturnPath(u("/\\evil.com"))).toBe("/");
    expect(safeReturnPath(u("https://x.pages.dev//evil.com"))).toBe("/");
  });
});

import { page } from "../functions/_middleware.js";
describe("login page", () => {
  const html = (...a) => page(...a).text();
  it("shows the app brand, labelled fields and a Sign in button, in the app's themes", async () => {
    const h = await html("Team sign-in", "", "", 200);
    expect(h).toContain("Ottawa <span>Collision Explorer</span>");
    expect(h).toContain("City of Ottawa Open Data");
    expect(h).toMatch(/<label for="username">Username<\/label>/);
    expect(h).toMatch(/<label for="password">Password<\/label>/);
    expect(h).toMatch(/autocomplete="current-password"/);
    expect(h).toContain(">Sign in</button>");
    expect(h).toContain("--accent:#2dd4bf");                    // Graphite and teal
    expect(h).toContain(':root[data-scheme="sand"]');           // Sand and teal
    expect(h).toContain('localStorage.getItem("ottawa-collisions-theme")');
    expect(h).not.toMatch(/<link|src="http|url\(http/);         // nothing loaded from elsewhere before sign-in
  });
  it("shows a wrong-password message as an alert, and escapes it", async () => {
    const h = await html("Team sign-in", "", "Incorrect <b>", 401);
    expect(h).toContain('role="alert">Incorrect &lt;b&gt;</div>');
    expect(page("x", "", "e", 401).status).toBe(401);
  });
  it("the not-configured page has no form fields", async () => {
    const h = await html("Login is not configured", "Set the variables.", "", 503);
    expect(h).not.toContain("<input");
    expect(h).toContain('class="notice">Set the variables.');
  });
});

import { SESSION_DAYS } from "../functions/_middleware.js";
describe("sign-in length", () => {
  it("lasts 1 day", () => expect(SESSION_DAYS).toBe(1));
});

import { onRequest, LOGOUT_PATH } from "../functions/_middleware.js";
describe("log out", () => {
  const env = { LOGIN_USERNAME: "u", LOGIN_PASSWORD: "p", SESSION_SECRET: "x".repeat(32) };
  const req = (method, path) => new Request("https://x.pages.dev" + path, { method });
  it("POST /logout clears the cookie and goes back to the sign-in page", async () => {
    const r = await onRequest({ request: req("POST", LOGOUT_PATH), env, next: () => new Response("app") });
    expect(r.status).toBe(303);
    expect(r.headers.get("Location")).toBe("/");
    expect(r.headers.get("Set-Cookie")).toMatch(/^session=; Path=\/;.*Max-Age=0/);
  });
  it("a GET to /logout (a link or a prefetch) does not sign anyone out", async () => {
    const r = await onRequest({ request: req("GET", LOGOUT_PATH), env, next: () => new Response("app") });
    expect(r.headers.get("Set-Cookie")).toBeNull();
  });
  it("the header has a small Log out button that posts to it", async () => {
    const { readFileSync } = await import("node:fs");
    const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
    expect(app).toContain('<form method="POST" action="/logout"');
    expect(app).toContain(">Log out</button>");
  });
});
