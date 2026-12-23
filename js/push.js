// 画面を消していても届く通知。終了時刻をサーバー（Supabase）に予約し、変わるたびに入れ替える。
const SERVER = "https://hxryoadlvsgkleyocaei.supabase.co/functions/v1/push";
const SENT_KEY = "pommo-push-sent-v1"; // 最後にサーバーへ伝えた予約
const MAX_JOBS = 30;
const MAX_AHEAD = 23 * 60 * 60 * 1000;

export const pushSupported = () =>
  "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function call(token, body) {
  const response = await fetch(SERVER, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
    keepalive: true // 直後に画面を消しても送りきる
  });
  if (!response.ok) throw new Error(`通知サーバー ${response.status}`);
  return response.json();
}

function keyBytes(key) {
  const raw = atob(key.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}

async function subscription(token) {
  const registration = await navigator.serviceWorker.ready;
  const current = await registration.pushManager.getSubscription();
  if (current) return current;
  const { key } = await call(token, { action: "key" });
  return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
}

function lastSent() {
  try { return localStorage.getItem(SENT_KEY) ?? "[]"; } catch (error) { return "[]"; }
}

// getToken() はログイン中ならトークン、していなければ null。onStatus("on" | "login" | "error")
export function createPush({ getToken, onStatus }) {
  let wanted = lastSent();
  let busy = null;

  async function send() {
    // 送っているあいだに予定が変わったら、最後の状態になるまで繰り返す（順番の入れ替わりを防ぐ）
    while (wanted !== lastSent()) {
      const token = await getToken();
      if (!token) return onStatus("login");
      const target = wanted;
      const now = Date.now();
      const jobs = JSON.parse(target).filter(job => job.at > now && job.at < now + MAX_AHEAD).slice(0, MAX_JOBS);
      const sub = await subscription(token);
      await call(token, { action: "schedule", subscription: sub.toJSON(), jobs });
      localStorage.setItem(SENT_KEY, target);
    }
    onStatus("on");
  }

  return {
    // jobs: [{ at, title, body }]
    update(jobs) {
      wanted = JSON.stringify(jobs);
      if (!busy && wanted === lastSent()) return Promise.resolve();
      busy ??= send()
        .catch(error => {
          console.warn("通知を予約できませんでした", error);
          onStatus("error");
        })
        .finally(() => { busy = null; });
      return busy;
    },
    // 通知をオンにしたとき、宛先の登録まで済ませて確かめる
    async prepare() {
      try {
        const token = await getToken();
        if (!token) return onStatus("login");
        await subscription(token);
        onStatus("on");
      } catch (error) {
        console.warn("通知を登録できませんでした", error);
        onStatus("error");
      }
    }
  };
}
