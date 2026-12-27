// What to tell the driver when a request fails.
export function errorMessage(error: unknown, fallback: string): string {
  if (!navigator.onLine) return "You're offline"
  const data = (error as { data?: { message?: unknown } | null } | undefined)?.data
  return typeof data?.message === 'string' ? data.message : fallback
}
