import test from "node:test";
import assert from "node:assert/strict";
import { METHODS, getMethod, flowBreakMinutes } from "../js/methods.js";
import { createState, start, pause, elapsed, remaining, isDue, finish } from "../js/engine.js";

const MIN = 60000;
const T0 = new Date(2026, 11, 23, 10, 0).getTime();
const run = (id, settings) => {
  const method = getMethod(id, settings);
  return { method, state: start(createState(method), T0) };
};

test("勉強法が6つそろっている", () => {
  assert.deepEqual(METHODS.map(m => m.id), ["pomodoro", "52-17", "ultradian", "flowtime", "attack", "custom"]);
});

test("一時停止中は時間が進まない", () => {
  let { state } = run("pomodoro");
  state = pause(state, T0 + 10 * MIN);
  assert.equal(elapsed(state, T0 + 60 * MIN), 10 * MIN);
  state = start(state, T0 + 60 * MIN);
  assert.equal(remaining(state, T0 + 65 * MIN), 10 * MIN);
});

test("ポモドーロは4回目の集中のあとだけ長い休憩", () => {
  const { method } = run("pomodoro");
  let state = createState(method);
  let now = T0;
  const breaks = [];
  for (let i = 0; i < 5; i++) {
    state = start(state, now);
    now += 25 * MIN;
    state = finish(state, method, now).state;
    breaks.push([state.phase, state.durationMs / MIN]);
    state = start(state, now);
    now += state.durationMs;
    state = finish(state, method, now).state;
    assert.equal(state.phase, "focus");
  }
  assert.deepEqual(breaks, [["break", 5], ["break", 5], ["break", 5], ["longBreak", 15], ["break", 5]]);
  assert.equal(state.round, 2);
});

test("スリープから戻っても、記録は予定の時間どおり", () => {
  const { method, state } = run("pomodoro");
  assert.equal(isDue(state, T0 + 25 * MIN - 1), false);
  assert.equal(isDue(state, T0 + 300 * MIN), true);
  const { session } = finish(state, method, T0 + 300 * MIN);
  assert.equal(session.seconds, 1500);
});

test("途中で終えると、実際に勉強した時間を記録して休憩へ", () => {
  const { method, state } = run("52-17");
  const result = finish({ ...state, subject: "英語", task: "長文" }, method, T0 + 12 * MIN);
  assert.equal(result.session.seconds, 720);
  assert.equal(result.session.subject, "英語");
  assert.equal(result.session.task, "長文");
  assert.equal(result.state.phase, "break");
  assert.equal(result.state.durationMs, 17 * MIN);
});

test("1分未満は記録せず、同じ回の集中に戻る", () => {
  const { method, state } = run("pomodoro");
  const result = finish(state, method, T0 + 59000);
  assert.equal(result.session, null);
  assert.equal(result.state.phase, "focus");
  assert.equal(result.state.round, 1);
  assert.equal(result.state.status, "idle");
});

test("休憩は記録しない", () => {
  const { method, state } = run("pomodoro");
  const rest = start(finish(state, method, T0 + 25 * MIN).state, T0 + 25 * MIN);
  assert.equal(finish(rest, method, T0 + 30 * MIN).session, null);
});

test("フロータイムは集中の長さで休憩が決まり、3時間で自動終了", () => {
  assert.deepEqual([10, 25, 26, 50, 51, 90, 91].map(flowBreakMinutes), [5, 5, 8, 8, 10, 10, 15]);
  const { method, state } = run("flowtime");
  assert.equal(remaining(state, T0 + 60 * MIN), null);
  assert.equal(finish(state, method, T0 + 40 * MIN).state.durationMs, 8 * MIN);
  assert.equal(isDue(state, T0 + 180 * MIN), true);
  assert.equal(finish(state, method, T0 + 600 * MIN).session.seconds, 180 * 60);
});

test("タイムアタックは休憩なしで集中に戻る", () => {
  const { method, state } = run("attack", { attack: 80 });
  assert.equal(state.durationMs, 80 * MIN);
  const result = finish(state, method, T0 + 80 * MIN);
  assert.equal(result.state.phase, "focus");
  assert.equal(result.state.round, 1);
});

test("カスタムの数値はおかしな値でも安全な範囲に収まる", () => {
  const m = getMethod("custom", { focus: "abc", rest: -3, long: 999, rounds: 0 });
  assert.deepEqual([m.focus, m.rest, m.long, m.rounds], [30, 1, 240, 1]);
});

test("一時停止を挟んでも同じ記録IDになる", () => {
  const { method, state } = run("pomodoro");
  const id = state.sessionId;
  assert.ok(id);
  const resumed = start(pause(state, T0 + MIN), T0 + 2 * MIN);
  assert.equal(finish(resumed, method, T0 + 10 * MIN).session.id, id);
});
