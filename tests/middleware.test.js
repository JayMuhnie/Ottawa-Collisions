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
