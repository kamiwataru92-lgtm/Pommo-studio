import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.9.6";
import webpush from "npm:web-push@3.6.7";
import { createHandler } from "./handler.js";

const SITE = "https://kamiwataru92-lgtm.github.io";
const FIREBASE_PROJECT = "kalender-abab5"; // Kalender と共通
const GOOGLE_KEYS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com")
);

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false }
});

let cached: { cronSecret: string; vapidPublic: string; vapidPrivate: string } | null = null;

// 通知用の鍵は、最初に使うときにここで作って DB に置く（外には公開鍵しか出さない）
async function config() {
  if (cached) return cached;
  const read = async () => {
    const { data, error } = await db.from("push_config").select("*").single();
    if (error) throw error;
    return data;
  };
  let row = await read();
  if (!row.vapid_public) {
    const keys = webpush.generateVAPIDKeys();
    const { error } = await db.from("push_config")
      .update({ vapid_public: keys.publicKey, vapid_private: keys.privateKey })
      .eq("id", true).is("vapid_public", null);
    if (error) throw error;
    row = await read(); // 同時に作られたときは先に入ったほうを使う
  }
  cached = { cronSecret: row.cron_secret, vapidPublic: row.vapid_public, vapidPrivate: row.vapid_private };
  return cached;
}

Deno.serve(createHandler({
  config,
  async verify(token: string) {
    try {
      const { payload } = await jwtVerify(token, GOOGLE_KEYS, {
        issuer: `https://securetoken.google.com/${FIREBASE_PROJECT}`,
        audience: FIREBASE_PROJECT,
        algorithms: ["RS256"]
      });
      return payload.sub || null;
    } catch (_error) {
      return null;
    }
  },
  async replace(uid: string, sub: any, jobs: unknown[]) {
    const { error } = await db.rpc("replace_push_jobs", {
      p_uid: uid, p_endpoint: sub.endpoint, p_p256dh: sub.keys.p256dh, p_auth: sub.keys.auth, p_jobs: jobs
    });
    if (error) throw error;
  },
  async claim() {
    const { data, error } = await db.rpc("claim_push_jobs");
    if (error) throw error;
    return data;
  },
  async send(job: any) {
    const { vapidPublic, vapidPrivate } = await config();
    const request = webpush.generateRequestDetails(
      { endpoint: job.endpoint, keys: { p256dh: job.p256dh, auth: job.auth } },
      JSON.stringify({ title: job.title, body: job.body }),
      { vapidDetails: { subject: SITE, publicKey: vapidPublic, privateKey: vapidPrivate }, TTL: 600, urgency: "high" }
    );
    const response = await fetch(request.endpoint, {
      method: request.method,
      headers: request.headers as Record<string, string>,
      body: request.body,
      signal: AbortSignal.timeout(10000)
    });
    await response.body?.cancel();
    return response.status;
  }
}, SITE));
