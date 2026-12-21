// R9 client check: /api/pi/complete is retried with growing waits on network
// errors and 5xx, a refusal (4xx) ends at once, repeated SDK callbacks never
// start a second completion, and Pi.createPayment is still called once with
// the same data. Fake window, Pi SDK and fetch; waits run instantly.
// Run from the project root: node --no-warnings --experimental-strip-types <this file>
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const ROOT = pathToFileURL(`${process.cwd()}/`).href;
const hook = `
export async function resolve(specifier, context, next) {
  if (specifier.startsWith("@/")) return next(new URL(specifier.slice(2) + ".ts", ${JSON.stringify(ROOT)}).href, context);
  return next(specifier, context);
}`;
register(`data:text/javascript,${encodeURIComponent(hook)}`, import.meta.url);

const waits = [];
globalThis.window = {
  sessionStorage: { getItem: () => "tok", setItem() {}, removeItem() {} },
  // Retry waits are recorded and run at once; the 10 min flow guard stays real.
  setTimeout: (fn, ms) => (ms >= 600_000 ? setTimeout(fn, ms) : (waits.push(ms), setImmediate(fn), 0)),
  clearTimeout: (id) => clearTimeout(id),
};
let answers = [];
const calls = [];
globalThis.fetch = async (path, init) => {
  calls.push({ path, body: JSON.parse(init.body) });
  const next = answers.length > 1 ? answers.shift() : answers[0];
  if (next === "network") throw new TypeError("Failed to fetch");
  return new Response(JSON.stringify(next.body), { status: next.status });
};
const created = [];
let sdk = null;
window.Pi = {
  createPayment: (data, callbacks) => {
    created.push(data);
    sdk = callbacks;
  },
};

const client = await import(`${ROOT}lib/omnidrop/pi-payment-client.ts`);
const results = [];
const ok = (label) => results.push(`ok  ${label}`);
const DONE = { status: 200, body: { ok: true, orderIds: ["OD-1"], orderStatus: "created" } };
const completes = () => calls.filter((c) => c.path === "/api/pi/complete").length;
const reset = (list) => {
  answers = list;
  calls.length = 0;
  waits.length = 0;
  created.length = 0;
};
const run = (fire, orderIds = ["OD-1"]) => {
  const outcome = client.startPiPayment({ amount: 1.5, memo: "OmniDrop", metadata: { quoteId: "Q-1", orderIds } }, { quoteId: "Q-1", orders: orderIds.map((id) => ({ order: { id } })) });
  fire();
  return outcome;
};

reset(["network", "network", DONE]);
let out = await run(() => sdk.onReadyForServerCompletion("PAY-1", "tx-1"));
assert.equal(out.status, "completed");
assert.deepEqual([completes(), waits.slice(0, 2)], [3, [2000, 4000]]);
ok("network error twice while completing -> retried after 2 s and 4 s, then completed (order created)");
assert.deepEqual(created, [{ amount: 1.5, memo: "OmniDrop", metadata: { quoteId: "Q-1", orderIds: ["OD-1"] } }]);
ok("Pi.createPayment called once with the same amount, memo and data (unchanged)");

reset([{ status: 503, body: { ok: false, reason: "orders_pending" } }, DONE]);
out = await run(() => sdk.onReadyForServerCompletion("PAY-2", "tx-2"));
assert.deepEqual([out.status, completes()], ["completed", 2]);
ok("server answers 503 orders_pending -> retried, then completed");

reset([{ status: 422, body: { ok: false, reason: "txid_mismatch" } }]);
out = await run(() => sdk.onReadyForServerCompletion("PAY-3", "tx-3"));
assert.deepEqual([out.status, out.reason, out.stage, completes()], ["error", "txid_mismatch", "completion", 1]);
ok("server refuses (422) -> no retry, error shown at once");

reset(["network"]);
out = await run(() => sdk.onReadyForServerCompletion("PAY-4", "tx-4"));
assert.deepEqual([out.status, out.reason, out.stage], ["error", "network", "completion"]);
assert.deepEqual([completes(), waits.filter((ms) => ms !== 3000)], [7, [2000, 4000, 8000, 15000, 30000, 60000]]);
ok("no connection the whole time -> 7 tries over ~2 min (2, 4, 8, 15, 30, 60 s), then the 'payment signed, not confirmed' error");

reset(["network", "network", DONE]);
out = await run(() => {
  sdk.onReadyForServerCompletion("PAY-5", "tx-5");
  sdk.onReadyForServerCompletion("PAY-5", "tx-5");
  void client.completeIncompletePayment({ identifier: "PAY-5", transaction: { txid: "tx-5" } });
});
assert.equal(out.status, "completed");
await new Promise((done) => setImmediate(done));
assert.equal(completes(), 3);
ok("the SDK repeats the callback and the login check finds the same payment -> one completion, no parallel or duplicate calls");

reset(["network", DONE]);
await client.completeIncompletePayment({ identifier: "PAY-6", transaction: { txid: "tx-6" } });
assert.equal(completes(), 2);
ok("signed payment found at login, network error -> retried and completed");
reset([DONE]);
await client.completeIncompletePayment({ identifier: "PAY-7", transaction: null });
assert.equal(completes(), 0);
ok("unsigned payment found at login -> nothing sent (unchanged)");

for (const body of [
  { orderStatus: "missing", orderIds: ["OD-1", "OD-2"] },
  { orderStatus: "created", orderIds: ["OD-1"] },
  { orderStatus: "created", orderIds: ["OD-1", "OD-X"] },
  { orderStatus: "created", orderIds: ["OD-1", "OD-1"] },
  { orderIds: ["OD-1", "OD-2"] },
]) {
  reset([{ status: 200, body: { ok: true, ...body } }]);
  out = await run(() => sdk.onReadyForServerCompletion("PAY-8", "tx-8"), ["OD-1", "OD-2"]);
  assert.deepEqual([out.status, out.paymentId, out.txid], ["verification_pending", "PAY-8", "tx-8"]);
}
ok("missing status or unconfirmed orders -> verification pending with payment and transaction IDs");

console.log(results.join("\n"));
console.log(`\n${results.length} checks passed`);
process.exit(0);
