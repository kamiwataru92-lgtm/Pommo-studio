import test from "node:test";
import assert from "node:assert/strict";
import { createHandler, validSubscription } from "../supabase/functions/push/handler.js";

const sub = { endpoint: "https://web.push.apple.com/abc", keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } };
const setup = (over = {}) => {
  const calls = { replace: [], send: [] };
  const handler = createHandler({
    config: async () => ({ cronSecret: "s3cret", vapidPublic: "PUB" }),
    verify: async t => (t === "good" ? "u1" : null),
    replace: async (...a) => { calls.replace.push(a); },
    claim: async () => [{ id: 1 }, { id: 2 }],
    send: async job => { calls.send.push(job.id); return 201; },
    ...over
  }, "https://site.example");
  const post = (body, headers = {}) => handler(new Request("https://x.example/", { method: "POST", headers, body: JSON.stringify(body) }));
  return { calls, post, handler };
};
const auth = { authorization: "Bearer good" };
const job = (at = Date.now() + 60000) => ({ at, title: "集中の時間が終わりました", body: "次は休憩です。" });

test("ログインしていない人は予約できない", async () => {
  const { calls, post } = setup();
  assert.equal((await post({ action: "schedule", subscription: sub, jobs: [job()] })).status, 401);
  assert.equal((await post({ action: "schedule", subscription: sub, jobs: [job()] }, { authorization: "Bearer bad" })).status, 401);
  assert.equal(calls.replace.length, 0);
});

test("予約と取り消し", async () => {
  const { calls, post } = setup();
  assert.equal((await post({ action: "schedule", subscription: sub, jobs: [job()] }, auth)).status, 200);
  assert.equal((await post({ action: "schedule", subscription: sub, jobs: [] }, auth)).status, 200);
  assert.deepEqual(calls.replace.map(c => [c[0], c[2].length]), [["u1", 1], ["u1", 0]]);
});

test("通知サービス以外の宛先は断る", () => {
  assert.equal(validSubscription(sub), true);
  for (const endpoint of ["http://web.push.apple.com/a", "https://evil.example/a", "https://web.push.apple.com.evil.example/a", "https://169.254.169.254/", "x"]) {
    assert.equal(validSubscription({ ...sub, endpoint }), false, endpoint);
  }
  assert.equal(validSubscription(null), false);
});

test("おかしな予約は断る", async () => {
  const { post } = setup();
  const bad = [[job(Date.now() - 3600000)], [job(Date.now() + 90000000)], [{ ...job(), title: "あ".repeat(61) }], Array(31).fill(job()), "x", [null]];
  for (const jobs of bad) assert.equal((await post({ action: "schedule", subscription: sub, jobs }, auth)).status, 400);
});

test("送信は合言葉が必要で、一時的な失敗は一度やり直す", async () => {
  let n = 0;
  const { post } = setup({ send: async () => (n++ === 0 ? 503 : 201) });
  assert.equal((await post({ action: "dispatch" })).status, 401);
  assert.equal((await post({ action: "dispatch" }, { ...auth, "x-cron-secret": "no" })).status, 401);
  const res = await post({ action: "dispatch" }, { "x-cron-secret": "s3cret" });
  assert.deepEqual(await res.json(), { sent: 2, failed: 0 });
  assert.equal(n, 3);
});
