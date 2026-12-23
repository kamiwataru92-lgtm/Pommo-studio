// Kalender と同じ Firebase を使った同期。
//   users/{uid}/study/{記録ID}  … 勉強の記録（このアプリだけが書く）
//   users/{uid}/data/kalender-* … Kalender のデータ（読むだけ）
import { firebaseConfig } from "./firebase-config.js";
import { KALENDER_KEYS } from "./records.js";

const SDK = "https://www.gstatic.com/firebasejs/10.14.1"; // Kalender と同じ版にそろえる

// hooks: getPending() / settled(kind, id) / getSession(id) / since()
//        onCloud(記録の一覧, since) / onKalender(キー, json) / onStatus(状態, メール)
export async function startSync(hooks) {
  let authMod, fs, auth, db;
  try {
    const [appMod, a, f] = await Promise.all(
      ["app", "auth", "firestore"].map(name => import(`${SDK}/firebase-${name}.js`))
    );
    authMod = a;
    fs = f;
    const app = appMod.initializeApp(firebaseConfig);
    auth = authMod.getAuth(app);
    auth.languageCode = "ja";
    try {
      db = fs.initializeFirestore(app, {
        localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() })
      });
    } catch (error) {
      db = fs.getFirestore(app);
    }
  } catch (error) {
    console.warn("同期を開始できませんでした", error);
    hooks.onStatus("offline");
    return null;
  }

  let uid = null;
  let stops = [];
  const sending = new Set();

  function push() {
    if (!uid) return;
    const owner = uid;
    const send = (kind, id, write) => {
      const key = `${owner}/${kind}/${id}`;
      if (sending.has(key)) return;
      sending.add(key);
      write()
        .then(() => hooks.settled(kind, id))
        .catch(error => {
          console.error("記録を送れませんでした", error);
          if (uid === owner) hooks.onStatus("error");
        })
        .finally(() => sending.delete(key));
    };

    const pending = hooks.getPending();
    const ref = id => fs.doc(db, "users", owner, "study", id);
    pending.add.forEach(id => {
      const session = hooks.getSession(id);
      if (session) send("add", id, () => fs.setDoc(ref(id), session));
      else hooks.settled("add", id);
    });
    pending.del.forEach(id => send("del", id, () => fs.deleteDoc(ref(id))));
  }

  authMod.onAuthStateChanged(auth, user => {
    stops.forEach(stop => stop());
    stops = [];
    uid = user?.uid ?? null;
    if (!user) return hooks.onStatus("out");

    hooks.onStatus("in", user.email);
    push();

    const failed = error => {
      console.error("同期が止まりました", error);
      hooks.onStatus("error");
    };
    const since = hooks.since();
    const study = fs.query(fs.collection(db, "users", uid, "study"), fs.where("date", ">=", since));
    stops.push(
      fs.onSnapshot(study, { includeMetadataChanges: true }, snap => {
        // オフラインの控えは不完全なことがあるので、サーバーと照らし合わせたものだけ使う
        if (!snap.metadata.fromCache) hooks.onCloud(snap.docs.map(d => d.data()), since);
      }, failed),
      ...KALENDER_KEYS.map(key =>
        fs.onSnapshot(fs.doc(db, "users", uid, "data", key), snap => {
          if (snap.exists() || !snap.metadata.fromCache) hooks.onKalender(key, snap.data()?.json ?? null);
        }, failed)
      )
    );
  });

  authMod.getRedirectResult(auth).catch(() => hooks.onStatus("loginFailed"));

  return {
    push,
    async login() {
      const provider = new authMod.GoogleAuthProvider();
      try {
        await authMod.signInWithPopup(auth, provider);
      } catch (error) {
        if (["auth/popup-blocked", "auth/operation-not-supported-in-this-environment"].includes(error.code)) {
          return authMod.signInWithRedirect(auth, provider);
        }
        if (!["auth/popup-closed-by-user", "auth/cancelled-popup-request"].includes(error.code)) {
          console.error(error);
          hooks.onStatus("loginFailed");
        }
      }
    },
    logout: () => authMod.signOut(auth),
    getIdToken: async () => (auth.currentUser ? auth.currentUser.getIdToken() : null)
  };
}
