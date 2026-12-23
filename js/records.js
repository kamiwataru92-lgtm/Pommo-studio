// 勉強の記録の計算と、Kalender のデータの読み取り（書き込みはしない）。

export function localDate(date = new Date()) {
  const pad = n => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function shiftDate(dateString, days) {
  const [y, m, d] = dateString.split("-").map(Number);
  return localDate(new Date(y, m - 1, d + days));
}

const byStart = (a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0);

export function addSession(list, session) {
  return list.some(item => item.id === session.id) ? list : [...list, session].sort(byStart);
}

export function removeSession(list, id) {
  return list.filter(item => item.id !== id);
}

// クラウド（since 以降だけを読んだもの）を正として、端末の記録と合わせる。
// pending はまだクラウドに届いていない追加・削除の記録ID。
export function mergeCloud(local, cloud, pending, since) {
  const cloudIds = new Set(cloud.map(item => item.id));
  const keep = local.filter(item => !cloudIds.has(item.id) && (item.date < since || pending.add.includes(item.id)));
  return [...keep, ...cloud.filter(item => !pending.del.includes(item.id))].sort(byStart);
}

export function summarize(list, date) {
  const totals = new Map();
  let seconds = 0;
  for (const item of list) {
    if (item.date !== date) continue;
    seconds += item.seconds;
    const name = item.subject || "科目なし";
    totals.set(name, (totals.get(name) || 0) + item.seconds);
  }
  return { seconds, subjects: [...totals].sort((a, b) => b[1] - a[1]) };
}

export function lastDays(list, today, count) {
  return Array.from({ length: count }, (_, i) => {
    const date = shiftDate(today, i - count + 1);
    return { date, seconds: summarize(list, date).seconds };
  });
}

export function formatMinutes(seconds) {
  const total = Math.floor(seconds / 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return `${m}分`;
  return m ? `${h}時間${m}分` : `${h}時間`;
}

export const KALENDER_KEYS = ["kalender-lessons-v1", "kalender-todos-v1", "kalender-events-v1"];

// get(キー) は JSON 文字列か null を返す関数
export function readKalender(get, today) {
  const load = key => {
    try {
      const value = JSON.parse(get(key) || "[]");
      return Array.isArray(value) ? value.filter(item => item && typeof item === "object") : [];
    } catch (error) {
      return [];
    }
  };
  const text = value => typeof value === "string" && value.trim() !== "";
  const [lessons, todos, events] = KALENDER_KEYS.map(load);

  return {
    subjects: [...new Set(lessons.filter(l => text(l.name)).map(l => l.name.trim()))],
    todos: todos.filter(t => t.date === today && !t.done && text(t.text)).map(t => t.text),
    events: events
      .filter(e => e.date === today && text(e.title))
      .map(e => ({ time: e.time || "", title: e.title }))
      .sort((a, b) => a.time.localeCompare(b.time))
  };
}
