/**
 * The automatic reading history (pure logic): which verses were read and when.
 *
 * A verse counts as read once it has been the verse in front of the reader for MIN_DWELL_MS; verses only scrolled past do
 * not. Reading continues one session while the reader stays in the same surah near the verses already read
 * (CONTINUITY_GAP) and does not stop for more than SESSION_IDLE_MS. Jumping to another surah, or far away inside the
 * same one, starts a new session. The history is independent of bookmarks and of the "last position" marker.
 * Kept in step with the Android app (ReadingLog.kt).
 */
export interface ReadingSession {
  id: string;
  surah: number;
  /** First and last verse read in this session (inclusive). */
  from: number;
  to: number;
  /** When the first / the last verse of the session was read (ms). */
  startMs: number;
  endMs: number;
  /** A removed entry, kept (dated) so that the removal reaches the other devices. */
  deleted: boolean;
}

export const MIN_DWELL_MS = 3_000;
export const SESSION_IDLE_MS = 10 * 60_000;
/** A screen shows several verses, so scrolling a page at a time moves the verse in front of the reader by about this many. */
export const CONTINUITY_GAP = 12;
export const MAX_LIVE_SESSIONS = 8_000;
export const TOMBSTONE_MAX_AGE_MS = 90 * 24 * 3600 * 1000;
/** A new session may begin at the topmost verse on screen (not just the one in the middle), up to this far back. */
export const START_HINT_MAX_BACK = 6;

/** Credits `verse` of `surah` as read at `now`; returns the new list and the id of the session it went into. */
export function credit(
  list: ReadingSession[],
  activeId: string | null,
  surah: number,
  verse: number,
  now: number,
  newId: () => string,
  startHint: number | null = null
): { list: ReadingSession[]; id: string } {
  const active = activeId === null ? undefined : list.find((s) => s.id === activeId && !s.deleted);
  const continues =
    !!active &&
    active.surah === surah &&
    verse >= active.from - CONTINUITY_GAP &&
    verse <= active.to + CONTINUITY_GAP &&
    now - active.endMs <= SESSION_IDLE_MS;
  if (continues && active) {
    const updated: ReadingSession = {
      ...active,
      from: Math.min(active.from, verse),
      to: Math.max(active.to, verse),
      endMs: Math.max(active.endMs, now),
    };
    return { list: list.map((s) => (s.id === active.id ? updated : s)), id: active.id };
  }
  const first =
    startHint !== null && startHint >= 1 && startHint <= verse && verse - startHint <= START_HINT_MAX_BACK
      ? startHint
      : verse;
  const created: ReadingSession = { id: newId(), surah, from: first, to: verse, startMs: now, endMs: now, deleted: false };
  return { list: [...list, created], id: created.id };
}

/** Removes one entry (as a dated tombstone, newer than any change the entry had). */
export function remove(list: ReadingSession[], id: string, now: number): ReadingSession[] {
  return list.map((s) => (s.id === id && !s.deleted ? { ...s, deleted: true, endMs: Math.max(s.endMs + 1, now) } : s));
}

export function clearAll(list: ReadingSession[], now: number): ReadingSession[] {
  return list.map((s) => (!s.deleted ? { ...s, deleted: true, endMs: Math.max(s.endMs + 1, now) } : s));
}

/** Union by id; for the same id the newest change wins (a removal wins a tie). Old tombstones and overflow are dropped. */
export function merge(a: ReadingSession[], b: ReadingSession[], now: number): ReadingSession[] {
  const byId = new Map<string, ReadingSession>();
  for (const s of [...a, ...b]) {
    const cur = byId.get(s.id);
    if (!cur || s.endMs > cur.endMs || (s.endMs === cur.endMs && s.deleted && !cur.deleted)) byId.set(s.id, s);
  }
  return prune(Array.from(byId.values()), now);
}

export function prune(list: ReadingSession[], now: number): ReadingSession[] {
  const cutoff = now - TOMBSTONE_MAX_AGE_MS;
  const live = list
    .filter((s) => !s.deleted)
    .sort((x, y) => y.endMs - x.endMs)
    .slice(0, MAX_LIVE_SESSIONS);
  const tombs = list.filter((s) => s.deleted && s.endMs > cutoff);
  return [...live, ...tombs].sort((x, y) => y.startMs - x.startMs);
}

/** Live entries, newest first. */
export function live(list: ReadingSession[]): ReadingSession[] {
  return list.filter((s) => !s.deleted).sort((x, y) => y.startMs - x.startMs);
}

export function signature(list: ReadingSession[]): string {
  return list
    .map((s) => `${s.id}|${s.surah}|${s.from}|${s.to}|${s.startMs}|${s.endMs}|${s.deleted ? 1 : 0}`)
    .sort()
    .join(";");
}
