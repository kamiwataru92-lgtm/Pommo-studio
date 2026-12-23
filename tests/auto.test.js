import test from "node:test";
import assert from "node:assert/strict";
import { getMethod } from "../js/methods.js";
import { createState, start, pause, remaining, finishPhase, catchUp, upcoming, describeStep } from "../js/engine.js";

const MIN = 60000;
const T0 = new Date(2026, 11, 23, 14, 0).getTime();
const run = (id, settings) => {
  const method = getMethod(id, settings);
  return { method, state: start(createState(method), T0) };
};
const minutes = steps => steps.map(s => (s.at - T0) / MIN);

test("ポモドーロは1セットぶんの区切りが最初に全部決まる", () => {
  const { method, state } = run("pomodoro");
  const steps = upcoming(state, method, true);
  assert.deepEqual(minutes(steps), [25, 30, 55, 60, 85, 90, 115, 130]);
  assert.deepEqual(steps.map(s => describeStep(s, method).body), [
    "5分休憩です。", "2回目の集中です。", "5分休憩です。", "3回目の集中です。",
    "5分休憩です。", "4回目の集中です。", "15分休憩です。", "おつかれさまでした。"
  ]);
});

test("自動でなければ次の1つだけ。一時停止中は無し", () => {
  const { method, state } = run("pomodoro");
  assert.deepEqual(minutes(upcoming(state, method, false)), [25]);
  assert.deepEqual(upcoming(pause(state, T0 + MIN), method, true), []);
});

test("一時停止したぶん、残りの区切りが後ろへずれる", () => {
  const { method, state } = run("pomodoro");
  const resumed = start(pause(state, T0 + 10 * MIN), T0 + 17 * MIN);
  assert.deepEqual(minutes(upcoming(resumed, method, true)).slice(0, 2), [32, 37]);
});

test("眠っていても、戻ったときに正しい位置まで進む", () => {
  const { method, state } = run("pomodoro");
  const { state: now, steps } = catchUp(state, method, T0 + 63 * MIN, true);
  assert.deepEqual([now.phase, now.round, now.status], ["focus", 3, "running"]);
  assert.equal(remaining(now, T0 + 63 * MIN), 22 * MIN);
  const sessions = steps.map(s => s.session).filter(Boolean);
  assert.deepEqual(sessions.map(s => s.seconds), [1500, 1500]);
  assert.equal(new Set(sessions.map(s => s.id)).size, 2);
});

test("一晩放置しても、1セットで止まる", () => {
  for (const [id, focus] of [["pomodoro", 1500], ["52-17", 3120], ["ultradian", 5400]]) {
    const { method, state } = run(id);
    const { state: end, steps } = catchUp(state, method, T0 + 48 * 60 * MIN, true);
    assert.deepEqual([end.phase, end.round, end.status], ["focus", 1, "idle"], id);
    assert.deepEqual(steps.map(s => s.session?.seconds).filter(Boolean), Array(4).fill(focus), id);
  }
});

test("タイムアタックは自動でも1回で終わる", () => {
  const { method, state } = run("attack");
  const steps = upcoming(state, method, true);
  assert.equal(steps.length, 1);
  assert.equal(steps[0].next.status, "idle");
  assert.equal(describeStep(steps[0], method).body, "おつかれさまでした。");
});

test("フロータイムは自分で終えたら休憩だけ自動。止め忘れでは続かない", () => {
  const { method, state } = run("flowtime");
  const rest = finishPhase(state, method, T0 + 40 * MIN, true).state;
  assert.deepEqual([rest.phase, rest.status], ["break", "running"]);
  const after = catchUp(rest, method, T0 + 600 * MIN, true).state;
  assert.deepEqual([after.phase, after.status, after.round], ["focus", "idle", 2]);
  assert.equal(catchUp(state, method, T0 + 600 * MIN, true).state.status, "idle");
});

test("1分未満で終えたら、自動でも始まらない", () => {
  const { method, state } = run("pomodoro");
  assert.equal(finishPhase(state, method, T0 + 30000, true).state.status, "idle");
});
