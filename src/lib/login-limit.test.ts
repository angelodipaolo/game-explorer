import { describe, expect, it } from "vitest";
import { allowLogin, clearLogin } from "./login-limit";

const from = (ip: string, extra = {}) => new Headers({ "cf-connecting-ip": ip, ...extra });

describe("login limit", () => {
  it("stops an address after ten tries, whatever X-Forwarded-For claims, and lets others in", () => {
    for (let i = 0; i < 10; i++) expect(allowLogin(from("203.0.113.1", { "x-forwarded-for": `10.0.0.${i}` }), 0)).toBe(true);
    expect(allowLogin(from("203.0.113.1"), 0)).toBe(false);
    expect(allowLogin(from("203.0.113.2"), 0)).toBe(true);
    expect(allowLogin(from("203.0.113.1"), 15 * 60 * 1000 + 1)).toBe(true);
  });

  it("forgets the count after a correct password", () => {
    for (let i = 0; i < 10; i++) allowLogin(from("203.0.113.3"), 0);
    clearLogin(from("203.0.113.3"));
    expect(allowLogin(from("203.0.113.3"), 0)).toBe(true);
  });
});
