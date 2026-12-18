import { createStarterState } from './starterData';
import type { ListmonkState } from './types';

export const LISTMONK_STORAGE_KEY = 'listmonk.nimi.studio.state.v1';

function isValidState(value: unknown): value is ListmonkState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  return (
    rec.version === 1 &&
    Array.isArray(rec.lists) &&
    Array.isArray(rec.subscribers) &&
    Array.isArray(rec.templates) &&
    Array.isArray(rec.campaigns)
  );
}

export function loadListmonkState(): ListmonkState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createStarterState();
  }
  try {
    const raw = window.localStorage.getItem(LISTMONK_STORAGE_KEY);
    if (!raw) return createStarterState();
    const parsed = JSON.parse(raw) as unknown;
    if (!isValidState(parsed)) {
      return createStarterState();
    }
    const starter = createStarterState();
    return {
      ...starter,
      ...parsed,
      testSendLog: Array.isArray(parsed.testSendLog) ? parsed.testSendLog : [],
      growthHistory:
        Array.isArray(parsed.growthHistory) && parsed.growthHistory.length > 0
          ? parsed.growthHistory
          : starter.growthHistory,
      theme:
        parsed.theme === 'light' || parsed.theme === 'dark' || parsed.theme === 'auto'
          ? parsed.theme
          : 'auto',
    };
  } catch {
    return createStarterState();
  }
}

export function saveListmonkState(state: ListmonkState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(LISTMONK_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota exceptions gracefully.
  }
}

export function resetListmonkState(): ListmonkState {
  const fresh = createStarterState();
  saveListmonkState(fresh);
  return fresh;
}
