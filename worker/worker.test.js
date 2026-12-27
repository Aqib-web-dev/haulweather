import { test } from "node:test";
import assert from "node:assert/strict";
import { timingSafeEqual } from "node:crypto";
import worker from "./worker.js";
crypto.subtle.timingSafeEqual ??= (a, b) => timingSafeEqual(Buffer.from(a), Buffer.from(b)); // Cloudflare has this built in, Node doesn't
const env = { WORKER_SECRET: "test-secret" }, good = { "X-Worker-Secret": "test-secret" };
const ask = async (url, init = {}, e = env) => {
  const sent = [], reply = new Response("[]");
  globalThis.fetch = async (...a) => (sent.push(a), reply);
  const r = await worker.fetch(new Request(url, init), e);
  return { status: r.status, sent, same: r === reply, read: reply.bodyUsed };
};
const U = "https://w.example/v1/forecast?latitude=1";
test("no secret or a wrong one is refused and nothing is sent on", async () => {
  for (const headers of [{}, { "X-Worker-Secret": "nope" }]) { const r = await ask(U, { headers }); assert.equal(r.status, 403); assert.equal(r.sent.length, 0); }
});
test("refuses everything if its own secret is not set", async () => assert.equal((await ask(U, { headers: good }, {})).status, 500));
test("only the forecast address and only GET", async () => {
  for (const [u, m] of [["https://w.example/v1/archive", "GET"], ["https://w.example/https://evil.example/v1/forecast", "GET"], [U, "POST"]]) { const r = await ask(u, { method: m, headers: good }); assert.equal(r.status, 404); assert.equal(r.sent.length, 0); }
});
test("sends only the address on, and passes the reply back unread", async () => {
  const r = await ask(U, { headers: good });
  assert.deepEqual(r.sent, [["https://api.open-meteo.com/v1/forecast?latitude=1"]]); assert.ok(r.same); assert.equal(r.read, false);
});
