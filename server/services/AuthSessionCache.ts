// Shared leaf cache helpers for active auth sessions and user records.
// Kept dependency-free so middleware and services share invalidation without circular imports.

export const AUTH_USER_CACHE_TTL_MS = 8_000;
export const AUTH_SESSION_CACHE_TTL_MS = 5_000;

export const authUserCache = new Map<string, { user: any; expiresAt: number }>();
export const authUserInFlight = new Map<string, Promise<any | null>>();
export const activeSessionCache = new Map<
  string,
  { userId: string; sessionExpiresAt: number; cacheExpiresAt: number }
>();

export function invalidateAuthUserCache(userId?: string): void {
  if (!userId) {
    authUserCache.clear();
    return;
  }
  authUserCache.delete(userId);
}

export function invalidateAuthSessionCache(sessionId?: string | null, userId?: string | null): void {
  if (!sessionId && !userId) {
    activeSessionCache.clear();
    return;
  }
  if (sessionId) {
    activeSessionCache.delete(sessionId);
  }
  if (userId) {
    for (const [sid, entry] of activeSessionCache.entries()) {
      if (entry.userId === userId) {
        activeSessionCache.delete(sid);
      }
    }
  }
}
