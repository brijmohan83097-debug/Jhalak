import { NavTab } from '../types';

export interface PreservedViewState {
  tab: NavTab;
  scrollY: number;
  reelId: string | null;
  reelIndex: number;
  savedAt: number;
}

const STORAGE_KEY = 'jhalak_preserved_view_state_v1';
const MAX_AGE_MS = 5 * 60 * 1000;

export function savePreservedViewState(state: Partial<PreservedViewState>): void {
  if (typeof window === 'undefined') return;
  try {
    const existing = readPreservedViewState();
    const merged: PreservedViewState = {
      tab: state.tab ?? existing?.tab ?? 'home',
      scrollY:
        typeof state.scrollY === 'number' && Number.isFinite(state.scrollY)
          ? Math.max(0, Math.round(state.scrollY))
          : existing?.scrollY ?? 0,
      reelId: state.reelId !== undefined ? state.reelId : existing?.reelId ?? null,
      reelIndex:
        typeof state.reelIndex === 'number' && Number.isFinite(state.reelIndex)
          ? Math.max(0, Math.floor(state.reelIndex))
          : existing?.reelIndex ?? 0,
      savedAt: Date.now(),
    };
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage quota errors
  }
}

export function readPreservedViewState(): PreservedViewState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PreservedViewState>;
    if (!parsed || typeof parsed.savedAt !== 'number') return null;
    if (Date.now() - parsed.savedAt > MAX_AGE_MS) {
      window.sessionStorage.removeItem(STORAGE_KEY);
      return null;
    }
    const validTabs: NavTab[] = ['home', 'explore', 'reels', 'messages', 'profile'];
    const tab: NavTab = validTabs.includes(parsed.tab as NavTab)
      ? (parsed.tab as NavTab)
      : 'home';
    return {
      tab,
      scrollY: typeof parsed.scrollY === 'number' && parsed.scrollY > 0 ? parsed.scrollY : 0,
      reelId: typeof parsed.reelId === 'string' && parsed.reelId ? parsed.reelId : null,
      reelIndex:
        typeof parsed.reelIndex === 'number' && parsed.reelIndex >= 0
          ? Math.floor(parsed.reelIndex)
          : 0,
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

export function clearPreservedViewState(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
