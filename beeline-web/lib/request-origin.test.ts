import assert from "node:assert/strict";
import { test } from "node:test";
import { isBeelineRequest } from "./request-origin.ts";

const renderHost = "beeline-mainnet-test.onrender.com";
function check(host: string, origin?: string, forwardedHost?: string) {
  const headers = new Headers({ host });
  if (origin) headers.set("origin", origin);
  if (forwardedHost) headers.set("x-forwarded-host", forwardedHost);
  return isBeelineRequest(new Request("https://" + host + "/api/swap", { method: "POST", headers }));
}

test("accepts Beeline’s mainnet proxy and ordinary same-origin requests", () => {
  assert.equal(check(renderHost, "https://usebeeline.xyz"), true);
  assert.equal(check(renderHost, "https://" + renderHost), true);
  assert.equal(check("localhost:3000", "http://localhost:3000"), true);
});

test("rejects unrelated origins, host pairs and spoofed forwarding headers", () => {
  assert.equal(check(renderHost, "https://other.example", "other.example"), false);
  assert.equal(check("other.onrender.com", "https://usebeeline.xyz", "usebeeline.xyz"), false);
  assert.equal(check(renderHost, "http://usebeeline.xyz"), false);
  assert.equal(check(renderHost), false);
});
