// 勉強法の一覧。時間はすべて分。
//   focus: null は「終わりを決めずに集中」（フロータイム）
//   rest:  null は休憩なし、"flow" は集中した長さで決まる
export const METHODS = [
  { id: "pomodoro", name: "ポモドーロ", timing: "25分集中、5分休憩。4回ごとに15分休む", fit: "暗記や課題を、こまめに区切って進めたいとき", focus: 25, rest: 5, long: 15, rounds: 4 },
  { id: "52-17", name: "52/17", timing: "52分集中、17分休憩", fit: "レポートや読書など、少し腰を据えたいとき", focus: 52, rest: 17 },
  { id: "ultradian", name: "ウルトラディアン", timing: "90分集中、20分休憩", fit: "難しい問題や論文に、深く取り組みたいとき", focus: 90, rest: 20 },
  { id: "flowtime", name: "フロータイム", timing: "好きなだけ集中し、その長さに合わせて5〜15分休む", fit: "のってきた集中を、途中で切りたくないとき", focus: null, rest: "flow" },
  { id: "attack", name: "タイムアタック", timing: "決めた時間で解ききる。休憩なし", fit: "過去問や模試を、本番の時間で解くとき", focus: 60, rest: null },
  { id: "custom", name: "カスタム", timing: "時間と回数を自分で決める", fit: "自分に合うリズムがあるとき", focus: 30, rest: 5, long: 15, rounds: 4 }
];

export const FLOW_LIMIT_MINUTES = 180; // 止め忘れ対策

export const DEFAULT_SETTINGS = { focus: 30, rest: 5, long: 15, rounds: 4, attack: 60 };

export function clampInt(value, min, max, fallback) {
  const n = Math.round(Number(value));
  if (value === "" || value === null || !Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function getMethod(id, settings = {}) {
  const method = METHODS.find(m => m.id === id) || METHODS[0];
  const d = DEFAULT_SETTINGS;
  const num = (key, max) => clampInt(settings[key] ?? d[key], 1, max, d[key]);

  if (method.id === "attack") return { ...method, focus: num("attack", 300) };
  if (method.id === "custom") {
    return { ...method, focus: num("focus", 240), rest: num("rest", 240), long: num("long", 240), rounds: num("rounds", 12) };
  }
  return { ...method };
}

export function flowBreakMinutes(focusedMinutes) {
  if (focusedMinutes <= 25) return 5;
  if (focusedMinutes <= 50) return 8;
  if (focusedMinutes <= 90) return 10;
  return 15;
}
