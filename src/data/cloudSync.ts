/**
 * Cloud sync of the reading history (last-read position + bookmarks) through the user's Google account.
 *
 * The backup XML (the same format as the file backup) is stored in one Firestore document per user, `users/{uid}`,
 * which only that user can read or write (see firestore.rules). Firebase is loaded on demand: visitors who never sign in
 * never download it. The newest change to each bookmark / the last-read position wins when two devices differ.
 */
import { useSyncExternalStore } from "react";
import { quranRepo } from "./quranRepository";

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
/** Local changes are sent after this quiet period (reading moves the last-read position all the time). */
const PUSH_DELAY_MS = 8000;

export type CloudSyncStatus = "signedOut" | "signingIn" | "syncing" | "synced" | "error";

export interface CloudSyncState {
  status: CloudSyncStatus;
  user: { name: string; email: string; photoURL: string | null } | null;
  lastSyncAt: number | null;
  error: string | null;
}

type Firebase = {
  auth: import("firebase/auth").Auth;
  db: import("firebase/firestore").Firestore;
  authMod: typeof import("firebase/auth");
  fsMod: typeof import("firebase/firestore");
};

let state: CloudSyncState = { status: "signedOut", user: null, lastSyncAt: null, error: null };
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

async function runSync(): Promise<void> {
  const fb = await loadFirebase();
  const user = fb.auth.currentUser;
  if (!user) return;
  setState({ status: "syncing", error: null });
  try {
    const ref = fb.fsMod.doc(fb.db, "users", user.uid);
    const snap = await fb.fsMod.getDoc(ref);
    const remoteXml = snap.exists() ? (snap.data().xml as string | undefined) ?? null : null;
    const { needsPush } = quranRepo.mergeCloudXml(remoteXml);
    if (needsPush) {
      await fb.fsMod.setDoc(ref, { xml: quranRepo.exportCloudXml(), updatedAt: fb.fsMod.serverTimestamp() });
    }
    setState({ status: "synced", lastSyncAt: Date.now(), error: null });
  } catch (e) {
    setState({ status: "error", error: describeError(e) });
  }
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
  if (!state.user) return;
  if (pushTimer !== null) window.clearTimeout(pushTimer);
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
  window.addEventListener("online", () => state.user && void syncNow());
  document.addEventListener("visibilitychange", () => {
    if (!state.user) return;
    if (document.visibilityState === "visible") void syncNow();
    else if (pushTimer !== null) void syncNow();
  });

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
      await syncNow();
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
