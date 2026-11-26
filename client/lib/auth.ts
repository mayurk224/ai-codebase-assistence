// An optimistic routing hint only. Spring's HttpOnly ACA_SESSION and /me
// remain the authority for authentication and access to protected data.
export const AUTH_COOKIE = 'acs_auth_cookie'
export const AUTH_RETURN_PATH = 'aca_auth_return_path'

export function resolveNextPath(next: string | null): string {
  if (!next || /[\\\u0000-\u0020]/.test(next)) return '/dashboard'
  // Exclude external URLs and auth pages, which can create redirect loops.
  if (!/^\/(dashboard|chat)(\/|\?|#|$)/.test(next)) return '/dashboard'
  return next
}
