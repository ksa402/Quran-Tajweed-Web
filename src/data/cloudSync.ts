/**
 * Cloud sync of the reading history (last-read position + bookmarks) through the user's Google account.
 *
 * Delta sync: every reading session and bookmark is one record under `users/{uid}` (sessions/, bookmarks/), and each
 * device's last position is `devices/{a|w}` (see firestore.rules; only the user can read or write them). Only what
 * changed travels: this device uploads its pending records and pulls the records the cloud changed after the last sync.
 * Firebase is loaded on demand: visitors who never sign in never download it. Sync can be automatic or manual only.
 */
import { useSyncExternalStore } from "react";
import { quranRepo } from "./quranRepository";
import type { ReadingSession, BookmarkSync, DevicePos } from "./readingLog";

const firebaseConfig = {
  apiKey: "AIzaSyCtY_x0FRC2jXX4kq5gudytKbYo0L1HmBU",
  authDomain: "quran-tajweed-7e82f.firebaseapp.com",
  projectId: "quran-tajweed-7e82f",
  storageBucket: "quran-tajweed-7e82f.firebasestorage.app",
  messagingSenderId: "1067287726163",
  appId: "1:1067287726163:web:076cacc5f89fcebfe71ea6",
};

const SIGNED_IN_FLAG = "quran_tajweed_web_cloud_signed_in";
const REDIRECT_FLAG = "quran_tajweed_web_cloud_redirect";
/** Local changes are sent at most this long after the first unsent change (reading keeps changing the position, so it is a fixed interval, not a quiet period). */
const PUSH_DELAY_MS = 30_000;
/** While the page is open, the other device's changes are pulled this often. */
const PULL_INTERVAL_MS = 60_000;

export type CloudSyncStatus = "signedOut" | "signingIn" | "syncing" | "synced" | "error";

export interface CloudSyncState {
  status: CloudSyncStatus;
  user: { name: string; email: string; photoURL: string | null } | null;
  lastSyncAt: number | null;
  error: string | null;
  /** Changes on this device that have not reached the cloud yet. */
  pending: number;
  autoSync: boolean;
}

type Firebase = {
  auth: import("firebase/auth").Auth;
  db: import("firebase/firestore").Firestore;
  authMod: typeof import("firebase/auth");
  fsMod: typeof import("firebase/firestore");
};

let state: CloudSyncState = {
  status: "signedOut",
  user: null,
  lastSyncAt: null,
  error: null,
  pending: quranRepo.getPendingCount(),
  autoSync: quranRepo.isAutoSyncEnabled(),
};
const listeners = new Set<() => void>();
function setState(patch: Partial<CloudSyncState>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

let fbPromise: Promise<Firebase> | null = null;
function loadFirebase(): Promise<Firebase> {
  if (!fbPromise) {
    fbPromise = (async () => {
      const [appMod, authMod, fsMod] = await Promise.all([
        import("firebase/app"),
        import("firebase/auth"),
        import("firebase/firestore"),
      ]);
      const app = appMod.initializeApp(firebaseConfig);
      return { auth: authMod.getAuth(app), db: fsMod.getFirestore(app), authMod, fsMod };
    })();
    fbPromise.catch(() => (fbPromise = null));
  }
  return fbPromise;
}

function flag(key: string, value?: boolean): boolean {
  try {
    if (value === true) localStorage.setItem(key, "1");
    else if (value === false) localStorage.removeItem(key);
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function describeError(e: unknown): string {
  const code = (e as { code?: string })?.code;
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") return "cancelled";
  if (code === "unavailable" || code === "auth/network-request-failed") return "offline";
  if (code === "permission-denied") return "permission-denied";
  return code ?? (e instanceof Error ? e.message : String(e));
}

let syncChain: Promise<void> = Promise.resolve();
let pushTimer: number | null = null;

const PUSH_TIMEOUT_MS = 30_000;
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = window.setTimeout(() => reject({ code: "unavailable" }), ms);
    p.then(
      (v) => { window.clearTimeout(t); resolve(v); },
      (e) => { window.clearTimeout(t); reject(e); }
    );
  });
}

async function runSync(): Promise<void> {
  const fb = await loadFirebase();
  const user = fb.auth.currentUser;
  if (!user) return;
  setState({ status: "syncing", error: null });
  try {
    await withTimeout(runDeltaSync(fb, user.uid), PUSH_TIMEOUT_MS * 2);
    setState({ status: "synced", lastSyncAt: Date.now(), error: null, pending: quranRepo.getPendingCount() });
  } catch (e) {
    setState({ status: "error", error: describeError(e), pending: quranRepo.getPendingCount() });
  }
}

async function runDeltaSync(fb: Firebase, uid: string): Promise<void> {
  const { fsMod, db } = fb;
  // One-time: bring in what the old single-document backup holds, then send everything once as separate records.
  if (!quranRepo.isLegacyMigrated(uid)) {
    const snap = await fsMod.getDocFromServer(fsMod.doc(db, "users", uid));
    if (snap.exists()) quranRepo.mergeCloudXml((snap.data().xml as string | undefined) ?? null);
    quranRepo.setLegacyMigrated(uid);
  }
  if (!quranRepo.isDeltaInitialized()) {
    quranRepo.markEverythingDirty();
    quranRepo.setDeltaInitialized();
  }
  // Pull: only records the cloud changed after the last sync.
  const cur = quranRepo.getSyncCursor();
  const since = new fsMod.Timestamp(cur.seconds, cur.nanos);
  let newest = cur;
  const track = (d: import("firebase/firestore").QueryDocumentSnapshot) => {
    const t = d.get("updatedAt") as import("firebase/firestore").Timestamp | undefined;
    if (t && (t.seconds > newest.seconds || (t.seconds === newest.seconds && t.nanoseconds > newest.nanos))) {
      newest = { seconds: t.seconds, nanos: t.nanoseconds };
    }
  };
  const fetchAll = (name: string) =>
    fsMod.getDocsFromServer(
      fsMod.query(fsMod.collection(db, "users", uid, name), fsMod.where("updatedAt", ">", since), fsMod.orderBy("updatedAt", "asc"))
    );
  const sessions: ReadingSession[] = [];
  for (const d of (await fetchAll("sessions")).docs) {
    track(d);
    const x = d.data();
    sessions.push({ id: d.id, surah: x.surah, from: x.from, to: x.to, startMs: x.startMs, endMs: x.endMs, deleted: !!x.deleted, src: x.src ?? "" });
  }
  const bookmarks: BookmarkSync[] = [];
  for (const d of (await fetchAll("bookmarks")).docs) {
    track(d);
    const x = d.data();
    bookmarks.push({ surah: x.surah, verse: x.verse, ts: x.ts, deleted: !!x.deleted, src: x.src ?? "" });
  }
  const devices: DevicePos[] = [];
  for (const d of (await fetchAll("devices")).docs) {
    track(d);
    const x = d.data();
    devices.push({ src: d.id, surah: x.surah, verse: x.verse, ts: x.ts });
  }
  quranRepo.applyPulled(sessions, bookmarks, devices);
  // Push: only what changed on this device.
  const pending = quranRepo.getPendingChanges();
  const ops: Array<[import("firebase/firestore").DocumentReference, Record<string, unknown>]> = [];
  const stamp = fsMod.serverTimestamp();
  for (const s of pending.sessions) {
    ops.push([fsMod.doc(db, "users", uid, "sessions", s.id), { surah: s.surah, from: s.from, to: s.to, startMs: s.startMs, endMs: s.endMs, src: s.src, deleted: s.deleted, updatedAt: stamp }]);
  }
  for (const b of pending.bookmarks) {
    ops.push([fsMod.doc(db, "users", uid, "bookmarks", `${b.surah}_${b.verse}`), { surah: b.surah, verse: b.verse, ts: b.ts, src: b.src, deleted: b.deleted, updatedAt: stamp }]);
  }
  if (pending.device) {
    ops.push([fsMod.doc(db, "users", uid, "devices", "w"), { surah: pending.device.surah, verse: pending.device.verse, ts: pending.device.ts, updatedAt: stamp }]);
  }
  for (let i = 0; i < ops.length; i += 400) {
    const batch = fsMod.writeBatch(db);
    for (const [ref, data] of ops.slice(i, i + 400)) batch.set(ref, data);
    await batch.commit();
  }
  if (ops.length) quranRepo.markPushed(pending);
  if (newest.seconds !== cur.seconds || newest.nanos !== cur.nanos) quranRepo.setSyncCursor(newest.seconds, newest.nanos);
}

/** Pulls the cloud copy, merges it into this device and pushes the result when it differs. Calls never overlap. */
export function syncNow(): Promise<void> {
  if (pushTimer !== null) {
    window.clearTimeout(pushTimer);
    pushTimer = null;
  }
  syncChain = syncChain.then(runSync, runSync);
  return syncChain;
}

function schedulePush(): void {
  if (!state.user || !quranRepo.isAutoSyncEnabled()) return;
  if (pushTimer !== null) return; // already scheduled: the interval is fixed, not restarted by every change
  pushTimer = window.setTimeout(() => {
    pushTimer = null;
    void syncNow();
  }, PUSH_DELAY_MS);
}

function setUser(u: import("firebase/auth").User | null): void {
  setState({
    user: u ? { name: u.displayName ?? "", email: u.email ?? "", photoURL: u.photoURL } : null,
    status: u ? state.status : "signedOut",
  });
}

let started = false;

/** Call once when the app starts: when the user signed in before, sign-in is restored and a sync runs at once. */
export async function startCloudSync(): Promise<void> {
  if (started) return;
  started = true;

  quranRepo.onLocalChange(schedulePush);
  quranRepo.onPendingChange(() => setState({ pending: quranRepo.getPendingCount() }));
  window.addEventListener("online", () => state.user && quranRepo.isAutoSyncEnabled() && void syncNow());
  document.addEventListener("visibilitychange", () => {
    if (!state.user || !quranRepo.isAutoSyncEnabled()) return;
    if (document.visibilityState === "visible") void syncNow();
    else if (quranRepo.getPendingCount() > 0) void syncNow();
  });
  window.addEventListener("pagehide", () => {
    if (state.user && quranRepo.isAutoSyncEnabled() && quranRepo.getPendingCount() > 0) void syncNow();
  });
  window.setInterval(() => {
    if (state.user && quranRepo.isAutoSyncEnabled() && document.visibilityState === "visible") void syncNow();
  }, PULL_INTERVAL_MS);

  if (!flag(SIGNED_IN_FLAG) && !flag(REDIRECT_FLAG)) return;
  try {
    const fb = await loadFirebase();
    if (flag(REDIRECT_FLAG)) {
      flag(REDIRECT_FLAG, false);
      await fb.authMod.getRedirectResult(fb.auth).catch((e) => {
        setState({ status: "signedOut", error: describeError(e) });
        return null;
      });
    }
    await new Promise<void>((resolve) => {
      const off = fb.authMod.onAuthStateChanged(fb.auth, (u) => {
        off();
        setUser(u);
        resolve();
      });
    });
    if (fb.auth.currentUser) {
      flag(SIGNED_IN_FLAG, true);
      if (quranRepo.isAutoSyncEnabled()) await syncNow();
    } else {
      flag(SIGNED_IN_FLAG, false);
      if (!state.error) setState({ status: "signedOut" });
    }
  } catch (e) {
    setState({ status: "error", error: describeError(e) });
  }
}

/** Loads Firebase ahead of time (when the account section is shown) so a later click can open the sign-in popup at once. */
export function preloadCloud(): void {
  void loadFirebase().catch(() => undefined);
}

export async function signInWithGoogle(): Promise<void> {
  setState({ status: "signingIn", error: null });
  try {
    const fb = await loadFirebase();
    const provider = new fb.authMod.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    try {
      await fb.authMod.signInWithPopup(fb.auth, provider);
    } catch (e) {
      const code = (e as { code?: string })?.code;
      if (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment") {
        flag(REDIRECT_FLAG, true);
        await fb.authMod.signInWithRedirect(fb.auth, provider);
        return;
      }
      throw e;
    }
    flag(SIGNED_IN_FLAG, true);
    setUser(fb.auth.currentUser);
    await syncNow();
  } catch (e) {
    const msg = describeError(e);
    setState({ status: state.user ? "error" : "signedOut", error: msg === "cancelled" ? null : msg });
  }
}

export async function signOutOfCloud(): Promise<void> {
  if (pushTimer !== null) {
    window.clearTimeout(pushTimer);
    pushTimer = null;
  }
  flag(SIGNED_IN_FLAG, false);
  try {
    const fb = await loadFirebase();
    await fb.authMod.signOut(fb.auth);
  } catch {
    /* already signed out */
  }
  setState({ user: null, status: "signedOut", lastSyncAt: null, error: null });
}

/** The user chose automatic sync on or off. Turning it on syncs at once. */
export function setAutoSync(enabled: boolean): void {
  quranRepo.setAutoSyncEnabled(enabled);
  setState({ autoSync: enabled });
  if (enabled) {
    if (state.user) void syncNow();
  } else if (pushTimer !== null) {
    window.clearTimeout(pushTimer);
    pushTimer = null;
  }
}

export const cloudSync = {
  subscribe(cb: () => void): () => void {
    listeners.add(cb);
    return () => listeners.delete(cb);
  },
  getState: (): CloudSyncState => state,
};

export function useCloudSync(): CloudSyncState {
  return useSyncExternalStore(cloudSync.subscribe, cloudSync.getState);
}
