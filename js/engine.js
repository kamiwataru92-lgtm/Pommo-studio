// タイマーの状態と進み方。画面にも保存にも触れない純粋な計算だけ。
// 経過時間は時刻の差で求めるので、タブが裏で止まってもずれない。
import { FLOW_LIMIT_MINUTES, flowBreakMinutes } from "./methods.js";
import { localDate } from "./records.js";

const MIN = 60000;
const MIN_SECONDS = 60; // これより短い集中は記録しない

export function createState(method, round = 1) {
  return {
    methodId: method.id,
    phase: "focus", // focus | break | longBreak
    round,
    status: "idle", // idle | running | paused
    durationMs: method.focus === null ? null : method.focus * MIN,
    banked: 0, // 一時停止までに進んだ時間
    startedAt: null, // 最後に動き出した時刻
    firstStartedAt: null, // この区間を始めた時刻
    sessionId: null,
    subject: "",
    task: ""
  };
}

export function start(state, now) {
  if (state.status === "running") return state;
  return {
    ...state,
    status: "running",
    startedAt: now,
    firstStartedAt: state.firstStartedAt ?? now,
    sessionId: state.sessionId ?? `${now}-${Math.random().toString(36).slice(2, 8)}`
  };
}

export function pause(state, now) {
  if (state.status !== "running") return state;
  return { ...state, status: "paused", banked: elapsed(state, now), startedAt: null };
}

function limitMs(state) {
  return state.durationMs ?? FLOW_LIMIT_MINUTES * MIN;
}

export function elapsed(state, now) {
  const running = state.status === "running" ? Math.max(0, now - state.startedAt) : 0;
  return Math.min(limitMs(state), state.banked + running);
}

// 残り時間。終わりを決めていないときは null
export function remaining(state, now) {
  return state.durationMs === null ? null : state.durationMs - elapsed(state, now);
}

export function isDue(state, now) {
  return state.status === "running" && elapsed(state, now) >= limitMs(state);
}

// 今の区間を終えて次へ進む。{ state: 次の状態（停止中）, session: 記録 or null }
export function finish(state, method, now) {
  const { subject, task } = state;
  const next = round => ({ ...createState(method, round), subject, task });

  if (state.phase !== "focus") {
    return { state: next(state.phase === "longBreak" ? 1 : state.round + 1), session: null };
  }

  const seconds = Math.floor(elapsed(state, now) / 1000);
  if (seconds < MIN_SECONDS) return { state: next(state.round), session: null };

  const startDate = new Date(state.firstStartedAt);
  const session = {
    id: state.sessionId,
    date: localDate(startDate),
    start: startDate.toISOString(),
    seconds,
    subject,
    task,
    method: method.id
  };

  if (method.rest === null) return { state: next(1), session };

  const isLong = Boolean(method.rounds) && state.round >= method.rounds;
  const minutes = method.rest === "flow" ? flowBreakMinutes(seconds / 60) : isLong ? method.long : method.rest;
  return {
    state: { ...next(state.round), phase: isLong ? "longBreak" : "break", durationMs: minutes * MIN },
    session
  };
}

const AUTO_ROUNDS = 4; // 回数の決まりがない勉強法を自動で続けるときの1セット

function willContinue(before, next, method) {
  if (method.rest === null) return false;
  // フロータイムが止め忘れの上限で終わったときは、続けない
  if (next.phase !== "focus") return before.durationMs !== null || before.banked < limitMs(before);
  if (method.focus === null) return false; // 終わりを決めない集中は、自分で始める
  return before.phase === "break" && before.round < (method.rounds || AUTO_ROUNDS);
}

// 1区間を終える。autoStart なら、セットの終わりまでは次の区間をその時刻から始める
export function finishPhase(state, method, now, autoStart) {
  const { state: next, session } = finish(state, method, now);
  const tooShort = state.phase === "focus" && !session;
  if (!autoStart || tooShort) return { state: next, session };
  if (willContinue({ ...state, banked: elapsed(state, now) }, next, method)) return { state: start(next, now), session };
  // 1セット終わったら1回目に戻す
  const setDone = next.phase === "focus" && method.focus !== null;
  return { state: setDone ? { ...next, round: 1 } : next, session };
}

// 予定の時刻を過ぎた区間を順に終える。眠っていたあいだに進んだはずの分もまとめて追いつく
export function catchUp(state, method, now, autoStart) {
  const steps = [];
  while (isDue(state, now)) {
    const at = state.startedAt + limitMs(state) - state.banked;
    const result = finishPhase(state, method, at, autoStart);
    steps.push({ at, ended: state, next: result.state, session: result.session });
    state = result.state;
  }
  return { state, steps };
}

// これから起きる区切りの一覧（通知の予約に使う）
export function upcoming(state, method, autoStart) {
  return catchUp(state, method, Infinity, autoStart).steps;
}

// 区切りを知らせる文。取り組む内容や科目は入れない
export function describeStep({ ended, next }, method) {
  const title = ended.phase === "focus" ? "集中の時間が終わりました" : "休憩が終わりました";
  const running = next.status === "running";
  if (ended.phase === "focus" && next.phase !== "focus") {
    const minutes = Math.round(next.durationMs / MIN);
    return { title, body: running ? `${minutes}分休憩です。` : `${minutes}分休みましょう。アプリで休憩を始められます。` };
  }
  if (running) return { title, body: `${next.round}回目の集中です。` };
  if (method.rest === null || ended.phase === "longBreak") return { title, body: "おつかれさまでした。" };
  return { title, body: "続けるときは、アプリで始めてください。" };
}
