import { METHODS, DEFAULT_SETTINGS, getMethod } from "./methods.js";
import { createState, start, pause, elapsed, remaining, isDue, finish } from "./engine.js";
import { KALENDER_KEYS, addSession, removeSession, mergeCloud, summarize, lastDays, localDate, shiftDate, formatMinutes, readKalender } from "./records.js";
import { unlockSound, chime, askNotification, notify, keepAwake } from "./alerts.js";
import { startSync } from "./sync.js";

const $ = id => document.getElementById(id);
const KEYS = {
  timer: "pommo-timer-v1",
  sessions: "pommo-sessions-v1", // Kalender も読む（未ログインのとき）
  pending: "pommo-pending-v1",
  settings: "pommo-settings-v1",
  cloud: "pommo-kalender-cache-v1"
};
const ADD_SUBJECT = "\u0000add";
const FLOW_FULL_MS = 90 * 60000; // フロータイムで器がいっぱいになる長さ

// ---- 保存 ----
function load(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "null");
    return value && Array.isArray(value) === Array.isArray(fallback) && typeof value === "object" ? value : fallback;
  } catch (error) {
    return fallback;
  }
}

function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    say("この端末に保存できませんでした。空き容量やプライベートモードを確認してください。");
  }
}

let settings, sessions, pending, cloudData, method, timer;
let sync = null;

function loadAll() {
  settings = { methodId: "pomodoro", autoStart: false, sound: true, notify: false, subject: "", subjects: [], ...DEFAULT_SETTINGS, ...load(KEYS.settings, {}) };
  if (!Array.isArray(settings.subjects)) settings.subjects = [];
  sessions = load(KEYS.sessions, []);
  pending = { add: [], del: [], ...load(KEYS.pending, {}) };
  cloudData = load(KEYS.cloud, {});
  loadTimer();
}

function loadTimer() {
  const saved = load(KEYS.timer, {});
  method = getMethod(saved.methodId ?? settings.methodId, settings);
  timer = saved.phase ? saved : createState(method);
}

function saveSettings() {
  save(KEYS.settings, settings);
}

function setTimer(next) {
  timer = next;
  save(KEYS.timer, timer);
}

// ---- 記録 ----
function record(session) {
  sessions = addSession(load(KEYS.sessions, []), session);
  save(KEYS.sessions, sessions);
  pending = { add: [], del: [], ...load(KEYS.pending, {}) };
  if (!pending.add.includes(session.id)) pending.add.push(session.id);
  save(KEYS.pending, pending);
  sync?.push();
}

function erase(id) {
  sessions = removeSession(load(KEYS.sessions, []), id);
  save(KEYS.sessions, sessions);
  pending = { add: [], del: [], ...load(KEYS.pending, {}) };
  pending.add = pending.add.filter(item => item !== id);
  if (!pending.del.includes(id)) pending.del.push(id);
  save(KEYS.pending, pending);
  sync?.push();
  render();
}

// ---- 進行 ----
function say(text) {
  $("notice").textContent = text;
}

const phaseLabel = phase => ({ focus: "集中", break: "休憩", longBreak: "長い休憩" })[phase];

function begin() {
  unlockSound();
  say("");
  setTimer(start(timer, Date.now()));
  render();
}

function endPhase(auto) {
  const now = Date.now();
  if (auto) {
    // 別のタブが先に進めていたら、それに合わせる
    loadTimer();
    if (!isDue(timer, now)) return render();
  }

  // 終了予定から大きく遅れて気づいたとき（スリープ復帰など）は、次を自動では始めない
  const late = auto && timer.durationMs !== null ? timer.banked + (now - timer.startedAt) - timer.durationMs : 0;
  const before = timer.phase;
  const { state, session } = finish(timer, method, now);
  if (session) record(session);

  const tooShort = before === "focus" && !session;
  const auto_next = settings.autoStart && !tooShort && method.rest !== null && late < 60000;
  setTimer(auto_next ? start(state, now) : state);

  if (session) say(`${session.subject ? session.subject + "を" : ""}${formatMinutes(session.seconds)}、記録しました。`);
  else if (tooShort) say("1分未満だったので、記録していません。");
  else say("");

  if (auto) {
    if (settings.sound) chime();
    navigator.vibrate?.([200, 100, 200]);
    if (settings.notify) {
      const title = before === "focus" ? "集中の時間が終わりました" : "休憩が終わりました";
      notify(title, method.rest === null ? "おつかれさまでした。" : `次は${phaseLabel(state.phase)}です。`);
    }
  }
  render();
}

// ---- 表示 ----
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function clock(ms, roundUp) {
  const total = roundUp ? Math.ceil(ms / 1000) : Math.floor(ms / 1000);
  const pad = n => String(n).padStart(2, "0");
  const h = Math.floor(total / 3600);
  const m = Math.floor(total / 60) % 60;
  return h ? `${h}:${pad(m)}:${pad(total % 60)}` : `${pad(m)}:${pad(total % 60)}`;
}

function kalender() {
  const get = key => {
    if (typeof cloudData[key] === "string") return cloudData[key];
    try { return localStorage.getItem(key); } catch (error) { return null; }
  };
  return readKalender(get, localDate());
}

function render() {
  const atHome = timer.phase === "focus" && timer.status === "idle";
  $("home").classList.toggle("hidden", !atHome);
  $("timer").classList.toggle("hidden", atHome);
  if (atHome) renderHome();
  else renderTimer();
  renderTime();
  keepAwake(timer.status === "running");
}

function renderHome() {
  const hour = new Date().getHours();
  const hello = hour >= 5 && hour < 11 ? "おはようございます" : hour >= 11 && hour < 18 ? "こんにちは" : "こんばんは";
  $("greeting").textContent = timer.round > 1 ? `${timer.round}回目の集中を始めましょう` : `${hello}。何に取り組みますか？`;

  const data = kalender();
  renderSubjects(data.subjects);
  if ($("task").value !== timer.task) $("task").value = timer.task;
  $("methodName").textContent = method.name;
  $("methodTiming").textContent = `${method.timing}。${method.fit}に。`;
  $("attackFields").classList.toggle("hidden", method.id !== "attack");
  $("customFields").classList.toggle("hidden", method.id !== "custom");
  $("resetRound").classList.toggle("hidden", timer.round === 1);

  $("plan").classList.toggle("hidden", !data.todos.length && !data.events.length);
  $("planTodos").replaceChildren(...data.todos.map(text => {
    const button = el("button", "", text);
    button.type = "button";
    button.title = "取り組むことに入れる";
    button.addEventListener("click", () => {
      setTimer({ ...timer, task: text });
      $("task").value = text;
      $("begin").focus();
    });
    return button;
  }));
  $("planEvents").replaceChildren(...data.events.map(e => el("li", "", `${e.time || "今日"}　${e.title}`)));

  renderRecords();
}

function renderSubjects(fromKalender) {
  const names = [...new Set([...fromKalender, ...settings.subjects])];
  // 選んだ科目が一覧から消えていたら「科目なし」に戻す
  const current = names.includes(settings.subject) ? settings.subject : "";
  const options = [new Option("科目なし", ""), ...names.map(n => new Option(n, n)), new Option("科目を追加…", ADD_SUBJECT)];
  $("subject").replaceChildren(...options);
  $("subject").value = current;

  $("ownSubjects").classList.toggle("hidden", !settings.subjects.length);
  $("ownSubjectList").replaceChildren(...settings.subjects.map(name => {
    const li = el("li");
    const button = el("button", "link", "外す");
    button.type = "button";
    button.setAttribute("aria-label", `${name}を外す`);
    button.addEventListener("click", () => {
      settings.subjects = settings.subjects.filter(n => n !== name);
      saveSettings();
      render();
    });
    li.append(el("span", "", name), button);
    return li;
  }));
}

function renderRecords() {
  const today = localDate();
  const { seconds, subjects } = summarize(sessions, today);
  $("todayTotal").textContent = seconds ? formatMinutes(seconds) : "";
  $("recordsEmpty").classList.toggle("hidden", seconds > 0);
  $("subjectList").replaceChildren(...subjects.map(([name, total]) => {
    const li = el("li");
    li.append(el("span", "", name), el("span", "", formatMinutes(total)));
    return li;
  }));

  const todays = sessions.filter(s => s.date === today);
  $("sessionDetails").classList.toggle("hidden", !todays.length);
  $("sessionList").replaceChildren(...todays.map(s => {
    const at = new Date(s.start).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
    const li = el("li");
    const button = el("button", "link", "削除");
    button.type = "button";
    button.setAttribute("aria-label", `${at}からの記録を削除`);
    button.addEventListener("click", () => {
      if (confirm(`${at}からの${formatMinutes(s.seconds)}の記録を削除しますか？`)) erase(s.id);
    });
    li.append(el("span", "", `${at}から${formatMinutes(s.seconds)}　${s.task || s.subject || "科目なし"}`), button);
    return li;
  }));

  const days = lastDays(sessions, today, 7);
  const max = Math.max(3600, ...days.map(d => d.seconds));
  $("week").replaceChildren(...days.map(({ date, seconds: total }) => {
    const [y, m, d] = date.split("-").map(Number);
    const li = el("li", date === today ? "today" : "");
    const bar = el("span", "bar");
    const fill = el("i");
    fill.style.height = `${(total / max) * 100}%`;
    bar.append(fill);
    const h = Math.floor(total / 3600);
    const min = Math.floor(total / 60) % 60;
    const value = el("span", "value", total ? (h ? `${h}:${String(min).padStart(2, "0")}` : `${min}分`) : "　");
    value.title = formatMinutes(total);
    li.append(value, bar, el("span", "", date === today ? "今日" : "日月火水木金土"[new Date(y, m - 1, d).getDay()]));
    return li;
  }));
}

function renderTimer() {
  const resting = timer.phase !== "focus";
  const waiting = timer.status === "idle";
  $("timer").classList.toggle("resting", resting);

  const round = method.rounds ? `${timer.round}/${method.rounds}回目` : method.rest === null ? "" : `${timer.round}回目`;
  $("phase").textContent = waiting
    ? `おつかれさまでした。${Math.round(timer.durationMs / 60000)}分休みましょう`
    : timer.status === "paused"
      ? `${phaseLabel(timer.phase)}を一時停止しています`
      : resting ? phaseLabel(timer.phase) : `${method.name}　${round}`;

  $("nowTask").textContent = resting ? "" : timer.task;
  $("nowSubject").textContent = resting ? "" : timer.subject;
  $("toggle").textContent = waiting ? "休憩を始める" : timer.status === "paused" ? "再開" : "一時停止";
  $("end").textContent = resting ? "休憩をとばす" : "ここで終える";
}

function renderTime() {
  const now = Date.now();
  const active = timer.status !== "idle";
  if (timer.phase === "focus" && !active) {
    document.title = "Pommo studio";
    return;
  }
  const left = remaining(timer, now);
  const text = left === null ? clock(elapsed(timer, now), false) : clock(left, true);
  $("time").textContent = text;
  $("time").classList.toggle("long", text.length > 5);
  const share = left === null ? Math.min(1, elapsed(timer, now) / FLOW_FULL_MS) : left / timer.durationMs;
  $("level").style.transform = `translateY(${Math.round((1 - share) * 3000) / 10}px)`;
  document.title = active ? `${text} ${phaseLabel(timer.phase)}` : "Pommo studio";
}

let shownDate = localDate();
function tick() {
  if (isDue(timer, Date.now())) endPhase(true);
  else if (timer.status === "running") renderTime();
  if (shownDate !== localDate()) {
    shownDate = localDate();
    render();
  }
}

// ---- 操作 ----
$("composer").addEventListener("submit", event => {
  event.preventDefault();
  timer = { ...timer, task: $("task").value.trim(), subject: $("subject").value };
  begin();
});
$("task").addEventListener("input", () => setTimer({ ...timer, task: $("task").value }));

$("toggle").addEventListener("click", () => {
  if (timer.status !== "running") return begin();
  setTimer(pause(timer, Date.now()));
  render();
});
$("end").addEventListener("click", () => {
  unlockSound();
  endPhase(false);
});
$("resetRound").addEventListener("click", () => {
  setTimer({ ...createState(method), task: timer.task });
  say("");
  render();
});

function useMethod(id) {
  settings.methodId = id;
  saveSettings();
  method = getMethod(id, settings);
  setTimer({ ...createState(method), task: timer.task });
  render();
}

$("openMethods").addEventListener("click", () => {
  $("methodList").replaceChildren(...METHODS.map(m => {
    const button = el("button", "method");
    button.type = "button";
    button.setAttribute("aria-pressed", String(m.id === method.id));
    button.append(el("strong", "", m.name), el("span", "", m.timing), el("span", "", `${m.fit}に`));
    button.addEventListener("click", () => {
      $("methodDialog").close();
      if (m.id !== method.id) useMethod(m.id);
    });
    return button;
  }));
  $("methodDialog").showModal();
  $("methodList").querySelector('[aria-pressed="true"]').focus();
});

document.querySelectorAll("[data-setting]").forEach(input => {
  input.addEventListener("change", () => {
    const key = input.dataset.setting;
    settings[key] = input.value;
    const fixed = getMethod(key === "attack" ? "attack" : "custom", settings);
    settings[key] = key === "attack" ? fixed.focus : fixed[key];
    input.value = settings[key];
    useMethod(method.id);
  });
});

$("subject").addEventListener("change", () => {
  if ($("subject").value === ADD_SUBJECT) {
    $("subject").value = settings.subject;
    $("newSubject").value = "";
    $("subjectDialog").showModal();
    return;
  }
  settings.subject = $("subject").value;
  saveSettings();
});
$("subjectForm").addEventListener("submit", () => {
  const name = $("newSubject").value.trim();
  if (!name) return;
  if (!settings.subjects.includes(name) && !kalender().subjects.includes(name)) settings.subjects.push(name);
  settings.subject = name;
  saveSettings();
  render();
});

$("openSettings").addEventListener("click", () => $("settingsDialog").showModal());
document.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", () => b.closest("dialog").close()));
document.querySelectorAll("[data-toggle]").forEach(box => {
  box.addEventListener("change", async () => {
    const key = box.dataset.toggle;
    if (key === "notify" && box.checked && !(await askNotification())) {
      box.checked = false;
      alert("通知が許可されていません。ブラウザの設定で許可してください。iPhoneでは、ホーム画面に追加してから使えます。");
    }
    if (key === "sound" && box.checked) {
      unlockSound();
      chime();
    }
    settings[key] = box.checked;
    saveSettings();
  });
});

function fillControls() {
  document.querySelectorAll("[data-setting]").forEach(i => { i.value = settings[i.dataset.setting]; });
  document.querySelectorAll("[data-toggle]").forEach(b => { b.checked = Boolean(settings[b.dataset.toggle]); });
}

// 別のタブ（Kalender を含む）での変更を取り込む
window.addEventListener("storage", event => {
  if (event.key === null || Object.values(KEYS).includes(event.key) || KALENDER_KEYS.includes(event.key)) {
    loadAll();
    fillControls();
    render();
  }
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") tick();
});

// ---- 同期 ----
const SYNC_TEXT = {
  out: "ログインすると、Kalenderの授業・やること・予定を使えて、勉強した時間がKalenderの「勉強」タブに出ます。Kalenderと同じGoogleアカウントを選んでください。",
  offline: "いまは同期できません。記録はこの端末に残り、次につながったときに送ります。",
  error: "同期が止まりました。ページを読み込み直してください。記録はこの端末に残っています。",
  loginFailed: "ログインできませんでした。もう一度試すか、SafariやChromeで開いてログインしてください。"
};

startSync({
  getPending: () => pending,
  getSession: id => sessions.find(s => s.id === id),
  settled(kind, id) {
    pending = { add: [], del: [], ...load(KEYS.pending, {}) };
    pending[kind] = pending[kind].filter(item => item !== id);
    save(KEYS.pending, pending);
  },
  since: () => shiftDate(localDate(), -60),
  onCloud(cloud, since) {
    pending = { add: [], del: [], ...load(KEYS.pending, {}) };
    sessions = mergeCloud(load(KEYS.sessions, []), cloud, pending, since);
    save(KEYS.sessions, sessions);
    render();
  },
  onKalender(key, json) {
    if (json === null) delete cloudData[key];
    else cloudData[key] = json;
    save(KEYS.cloud, cloudData);
    render();
  },
  onStatus(status, email) {
    $("syncStatus").textContent = status === "in" ? `${email || "ログイン中"}で同期しています。` : SYNC_TEXT[status];
    $("login").classList.toggle("hidden", status !== "out" && status !== "loginFailed");
    $("logout").classList.toggle("hidden", status !== "in" && status !== "error");
    if (status === "out" && Object.keys(cloudData).length) {
      cloudData = {};
      save(KEYS.cloud, cloudData);
      render();
    }
  }
}).then(api => {
  sync = api;
  sync?.push();
});

$("login").addEventListener("click", () => sync?.login());
$("logout").addEventListener("click", () => {
  if (confirm("ログアウトしますか？\n同じブラウザのKalenderもログアウトします。記録はこの端末に残ります。")) sync?.logout();
});

// ---- 起動 ----
loadAll();
fillControls();
render();
tick();
try {
  new Worker(new URL("./tick-worker.js", import.meta.url)).onmessage = tick;
} catch (error) {
  setInterval(tick, 1000);
}
navigator.serviceWorker?.register("sw.js").catch(error => console.warn("オフライン対応を準備できませんでした", error));
