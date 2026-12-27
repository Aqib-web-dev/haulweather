// What to tell the driver when a request fails.
export function errorMessage(error: unknown, fallback: string): string {
  if (!navigator.onLine) return "You're offline"
  const data = (error as { data?: { message?: unknown } | null } | undefined)?.data
  return typeof data?.message === 'string' ? data.message : fallback
}

// Asking again can't help with a request that was wrong, no truck route or the daily limit.
const REFUSED_STATUSES: unknown[] = [400, 422, 429]

export const canAskAgain = (error: unknown) =>
  !REFUSED_STATUSES.includes((error as { status?: unknown } | undefined)?.status)
