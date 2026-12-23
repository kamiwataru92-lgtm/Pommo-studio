import test from "node:test";
import assert from "node:assert/strict";
import { localDate, addSession, removeSession, mergeCloud, summarize, lastDays, formatMinutes, readKalender } from "../js/records.js";

const s = (id, date, seconds, subject = "") => ({ id, date, seconds, subject, start: `${date}T10:00:00` });

test("日付は端末の日付で、開始した日になる", () => {
  assert.equal(localDate(new Date(2026, 11, 23, 23, 50)), "2026-12-23");
});

test("同じ記録は二重に入らない", () => {
  const list = addSession([], s("a", "2026-12-23", 60));
  assert.equal(addSession(list, s("a", "2026-12-23", 60)).length, 1);
  assert.equal(removeSession(list, "a").length, 0);
});

test("科目ごとの合計は長い順", () => {
  const list = [s("a", "2026-12-23", 600, "英語"), s("b", "2026-12-23", 1500, "数学"), s("c", "2026-12-23", 1200, "英語"), s("d", "2026-12-22", 900)];
  assert.deepEqual(summarize(list, "2026-12-23"), { seconds: 3300, subjects: [["英語", 1800], ["数学", 1500]] });
  assert.deepEqual(summarize(list, "2026-12-22").subjects, [["科目なし", 900]]);
});

test("直近7日は月をまたいでも連続する", () => {
  const days = lastDays([s("a", "2026-12-31", 60)], "2027-01-03", 7);
  assert.deepEqual(days.map(d => d.date), ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
  assert.equal(days[3].seconds, 60);
});

test("時間の表示", () => {
  assert.deepEqual([0, 59, 60, 3540, 3600, 6000].map(formatMinutes), ["0分", "0分", "1分", "59分", "1時間", "1時間40分"]);
});

test("クラウドとの統合：未送信は残り、他端末での削除と未送信の削除が反映される", () => {
  const local = [s("old", "2026-01-01", 60), s("gone", "2026-12-20", 60), s("new", "2026-12-23", 60)];
  const cloud = [s("other", "2026-12-22", 60), s("deleted", "2026-12-21", 60)];
  const merged = mergeCloud(local, cloud, { add: ["new"], del: ["deleted"] }, "2026-10-24");
  assert.deepEqual(merged.map(x => x.id), ["old", "other", "new"]);
});

test("Kalenderの授業・やること・予定を読む", () => {
  const raw = {
    "kalender-lessons-v1": JSON.stringify([{ id: 1, name: "国際経済学" }, { id: 2, name: "国際経済学" }, { id: 3, name: "経済政策論" }]),
    "kalender-todos-v1": JSON.stringify([{ id: 1, date: "2026-12-23", text: "レポート", done: false }, { id: 2, date: "2026-12-23", text: "済み", done: true }, { id: 3, date: "2026-12-22", text: "昨日", done: false }]),
    "kalender-events-v1": JSON.stringify([{ id: 1, date: "2026-12-23", time: "15:00", title: "ゼミ" }, { id: 2, date: "2026-12-23", time: "", title: "提出日" }])
  };
  const k = readKalender(key => raw[key] ?? null, "2026-12-23");
  assert.deepEqual(k.subjects, ["国際経済学", "経済政策論"]);
  assert.deepEqual(k.todos, ["レポート"]);
  assert.deepEqual(k.events, [{ time: "", title: "提出日" }, { time: "15:00", title: "ゼミ" }]);
});

test("Kalenderのデータが無い・壊れているときは空", () => {
  const empty = { subjects: [], todos: [], events: [] };
  assert.deepEqual(readKalender(() => null, "2026-12-23"), empty);
  assert.deepEqual(readKalender(() => "{壊れ", "2026-12-23"), empty);
  assert.deepEqual(readKalender(() => '[null,{"name":5}]', "2026-12-23"), empty);
});
