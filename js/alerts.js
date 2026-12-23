// 音・通知・画面を消さない設定
let audio = null;

// 音はユーザーの操作の中で準備しないと鳴らせない
export function unlockSound() {
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state !== "running") audio.resume().catch(() => {});
  } catch (error) {
    audio = null;
  }
}

export function chime() {
  if (!audio) return;
  audio.resume().catch(() => {});
  [523.25, 659.25, 783.99].forEach((frequency, i) => {
    const at = audio.currentTime + 0.05 + i * 0.35;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.35, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 1.4);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(at);
    oscillator.stop(at + 1.5);
  });
}

export async function askNotification() {
  if (!("Notification" in window)) return false;
  return (await Notification.requestPermission()) === "granted";
}

export async function notify(title, body) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const options = { body, tag: "pommo", icon: "icons/icon-192.png" };
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration) await registration.showNotification(title, options);
    else new Notification(title, options);
  } catch (error) {
    console.warn("通知を出せませんでした", error);
  }
}

let wanted = false;
let lock = null;
let requesting = false;

export async function keepAwake(on) {
  wanted = on;
  if (!on) {
    lock?.release().catch(() => {});
    lock = null;
    return;
  }
  if (lock || requesting || !navigator.wakeLock || document.visibilityState !== "visible") return;
  requesting = true;
  try {
    const got = await navigator.wakeLock.request("screen");
    if (!wanted) return void got.release();
    lock = got;
    got.addEventListener("release", () => { if (lock === got) lock = null; });
  } catch (error) {
    // 省電力モードなどで断られることがある。タイマーには影響しない
  } finally {
    requesting = false;
  }
}

document.addEventListener("visibilitychange", () => {
  if (wanted) keepAwake(true);
});
