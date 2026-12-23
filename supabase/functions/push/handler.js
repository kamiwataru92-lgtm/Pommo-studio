// 通知の予約・取り消し・送信。外部とのやりとりは deps で受け取る（テストできるように）。
//   verify(token) → uid か null / config() → { cronSecret, vapidPublic }
//   replace(uid, subscription, jobs) / claim() → 予約の一覧 / send(job) → HTTP ステータス
const MAX_JOBS = 30;
const MAX_AHEAD = 24 * 60 * 60 * 1000;

// 通知サービス以外の場所へ送らせない
const PUSH_HOSTS = [/^web\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];

export function validSubscription(sub) {
  try {
    const url = new URL(sub.endpoint);
    return url.protocol === "https:" && !url.port && !url.username && sub.endpoint.length <= 1000
      && PUSH_HOSTS.some(host => host.test(url.hostname))
      && /^[\w-]{80,100}={0,2}$/.test(sub.keys.p256dh) && /^[\w-]{20,30}={0,2}$/.test(sub.keys.auth);
  } catch (error) {
    return false;
  }
}

export function validJobs(jobs, now) {
  const text = (value, max) => typeof value === "string" && value.length > 0 && value.length <= max;
  return Array.isArray(jobs) && jobs.length <= MAX_JOBS
    && jobs.every(j => j && Number.isFinite(j.at) && j.at > now - 60000 && j.at < now + MAX_AHEAD && text(j.title, 60) && text(j.body, 120));
}

export function createHandler(deps, allowedOrigin) {
  const headers = {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, content-type",
    "Content-Type": "application/json"
  };
  const reply = (status, body) => new Response(JSON.stringify(body), { status, headers });

  async function sendOne(job) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const status = await deps.send(job);
        if (status < 500 && status !== 429) return status;
      } catch (error) {
        console.error("送信に失敗しました", String(error));
      }
    }
    return 0;
  }

  return async req => {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (req.method !== "POST") return reply(405, { error: "method" });

    let body;
    try {
      const raw = await req.text();
      if (raw.length > 20000) return reply(413, { error: "too large" });
      body = JSON.parse(raw);
    } catch (error) {
      return reply(400, { error: "json" });
    }

    try {
      if (body?.action === "dispatch") {
        const { cronSecret } = await deps.config();
        if (!cronSecret || req.headers.get("x-cron-secret") !== cronSecret) return reply(401, { error: "secret" });
        const statuses = await Promise.all((await deps.claim()).map(sendOne));
        const failed = statuses.filter(s => s < 200 || s > 299);
        if (failed.length) console.error("届かなかった通知", failed.join(","));
        return reply(200, { sent: statuses.length - failed.length, failed: failed.length });
      }

      const token = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
      const uid = token ? await deps.verify(token) : null;
      if (!uid) return reply(401, { error: "login" });

      if (body?.action === "key") return reply(200, { key: (await deps.config()).vapidPublic });
      if (body?.action === "schedule") {
        if (!validSubscription(body.subscription) || !validJobs(body.jobs, Date.now())) return reply(400, { error: "input" });
        await deps.replace(uid, body.subscription, body.jobs.map(({ at, title, body: text }) => ({ at, title, body: text })));
        return reply(200, { ok: true });
      }
      return reply(400, { error: "action" });
    } catch (error) {
      console.error(String(error?.message || error));
      return reply(500, { error: "server" });
    }
  };
}
