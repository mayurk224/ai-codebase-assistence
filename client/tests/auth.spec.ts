import { expect, test, Page } from '@playwright/test'
import { NextRequest } from 'next/server'
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'
import { proxy, config } from '../proxy'
import { AUTH_COOKIE, AUTH_RETURN_PATH, resolveNextPath } from '../lib/auth'

// Authentication tests should not contact a running backend while the dashboard mounts.
test.beforeEach(async ({ page }) => {
  await page.route('**/api/repos?*', route => route.fulfill({ json: [] }))
})

const user = {
  id: '1', githubId: 123, githubUsername: 'octocat',
  displayName: 'Dashboard User', avatarUrl: null,
}

async function sessionHint(page: Page) {
  await page.context().addCookies([
    { name: AUTH_COOKIE, value: '1', url: 'http://localhost:3000' },
  ])
}

test('proxy accepts the login cookie and preserves deep-link query parameters', async () => {
  for (const path of ['/dashboard', '/dashboard/settings', '/chat/thread']) {
    expect(unstable_doesMiddlewareMatch({ config, url: path })).toBe(true)
    const request = new NextRequest(`http://localhost:3000${path}?tab=recent`, {
      headers: { cookie: `${AUTH_COOKIE}=1` },
    })
    expect(proxy(request).headers.get('location')).toBeNull()
    const redirect = proxy(new NextRequest(request.url)).headers.get('location')!
    expect(new URL(redirect).searchParams.get('next')).toBe(`${path}?tab=recent`)
  }
  expect(proxy(new NextRequest('http://localhost:3000/login', {
    headers: { cookie: `${AUTH_COOKIE}=1` },
  })).headers.get('location')).toBeNull()
})

test('redirect destinations exclude external URLs, script URLs and auth loops', () => {
  for (const next of [null, '//example.com', '/\\example.com', 'javascript:alert(1)',
    '/login', '/auth/callback', '/dashboard/\n/evil', '/dashboardish']) {
    expect(resolveNextPath(next)).toBe('/dashboard')
  }
  expect(resolveNextPath('/dashboard?tab=recent')).toBe('/dashboard?tab=recent')
})

test('OAuth callback establishes the hint and loads the dashboard; reload persists access', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/api/auth/me', route => {
    expect(route.request().url()).toBe('http://localhost:3000/api/auth/me')
    return route.fulfill({ json: user })
  })
  await page.goto('/auth/callback')
  await expect(page).toHaveURL('/dashboard')
  await expect(page.getByRole('heading', { name: user.displayName })).toBeVisible()
  expect((await page.context().cookies()).find(c => c.name === AUTH_COOKIE)?.value).toBe('1')
  await page.reload()
  await expect(page.getByRole('heading', { name: user.displayName })).toBeVisible()
  expect(errors).toEqual([])
})

test('login button completes the OAuth round trip with the same-origin session cookie', async ({ page }) => {
  let signedIn = false
  await page.route('**/api/auth/me', route => {
    if (!signedIn) return route.fulfill({ status: 401 })
    expect(route.request().headers().cookie).toContain('ACA_SESSION=test-session')
    return route.fulfill({ json: user })
  })
  await page.route('**/oauth2/authorization/github', route => {
    signedIn = true
    return route.fulfill({ status: 302, headers: {
      location: '/auth/callback',
      'set-cookie': 'ACA_SESSION=test-session; Path=/; HttpOnly; SameSite=Lax',
    } })
  })
  await page.goto('/login?next=%2Fdashboard%3Ftab%3Drecent')
  await page.getByRole('button', { name: 'Login with GitHub' }).click()
  await expect(page).toHaveURL('/dashboard?tab=recent')
  await expect(page.getByRole('heading', { name: user.displayName })).toBeVisible()
})

test('valid backend session recovers when the frontend hint is absent', async ({ page }) => {
  await page.route('**/api/auth/me', route => route.fulfill({ json: user }))
  await page.goto('/dashboard?tab=recent')
  await expect(page).toHaveURL('/dashboard?tab=recent')
  await expect(page.getByRole('heading', { name: user.displayName })).toBeVisible()
})

test('missing or expired sessions reach login even with a stale or forged hint', async ({ page }) => {
  await page.route('**/api/auth/me', route => route.fulfill({ status: 401 }))
  for (const hint of [false, true]) {
    if (hint) await sessionHint(page)
    await page.goto('/dashboard')
    await expect(page).toHaveURL(/\/login\?next=/)
    await expect(page.getByRole('button', { name: 'Login with GitHub' })).toBeVisible()
    expect((await page.context().cookies()).find(c => c.name === AUTH_COOKIE)).toBeUndefined()
  }
})

test('OAuth denial and a callback without a session show a useful sign-in error', async ({ page }) => {
  await page.route('**/api/auth/me', route => route.fulfill({ status: 401 }))
  for (const path of ['/auth/callback?error=access_denied', '/auth/callback']) {
    await page.goto(path)
    await expect(page).toHaveURL('/login?error=oauth_failed')
    await expect(page.getByText("We couldn't complete sign-in with GitHub. Please try again.")).toBeVisible()
  }
})

test('server errors and network failures allow retry without clearing the session hint', async ({ page }) => {
  for (const failure of ['server', 'network']) {
    await sessionHint(page)
    let failed = true
    await page.route('**/api/auth/me', route => {
      if (!failed) return route.fulfill({ json: user })
      return failure === 'network' ? route.abort('failed') : route.fulfill({ status: 503 })
    })
    await page.goto('/dashboard')
    await expect(page.getByText("We couldn't verify your session. Please try again.")).toBeVisible()
    await expect(page).toHaveURL('/dashboard')
    expect((await page.context().cookies()).find(c => c.name === AUTH_COOKIE)?.value).toBe('1')
    failed = false
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByRole('heading', { name: user.displayName })).toBeVisible()
    await page.unroute('**/api/auth/me')
  }
})

test('forbidden users see an access error without redirecting or showing a profile', async ({ page }) => {
  await sessionHint(page)
  await page.route('**/api/auth/me', route => route.fulfill({ status: 403 }))
  await page.goto('/dashboard')
  await expect(page.getByText('You do not have permission to view this page.')).toBeVisible()
  await expect(page.getByRole('heading', { name: user.displayName })).toHaveCount(0)
  await expect(page).toHaveURL('/dashboard')
})

test('logout clears cached authentication and prevents dashboard re-entry', async ({ page }) => {
  await sessionHint(page)
  let signedIn = true
  await page.route('**/api/auth/me', route => signedIn
    ? route.fulfill({ json: user }) : route.fulfill({ status: 401 }))
  await page.route('**/api/auth/logout', route => {
    signedIn = false
    return route.fulfill({ status: 204 })
  })
  await page.goto('/dashboard')
  await page.getByRole('button', { name: 'Log out', exact: true }).click()
  await expect(page).toHaveURL(/\/login(?:\?|$)/)
  await expect(page.getByRole('button', { name: 'Login with GitHub' })).toBeVisible()
  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/login\?next=/)
})

test('callback restores a saved destination and rejects unsafe next parameters', async ({ page }) => {
  await page.route('**/api/auth/me', route => route.fulfill({ json: user }))
  await page.addInitScript(({ key }) => sessionStorage.setItem(key, '/dashboard?tab=recent'), { key: AUTH_RETURN_PATH })
  await page.goto('/auth/callback')
  await expect(page).toHaveURL('/dashboard?tab=recent')
  await page.goto('/login?next=javascript%3Aalert(1)')
  await expect(page).toHaveURL('/dashboard')
  await page.goto('/auth/callback?next=%2F%2Fevil.example')
  await expect(page).toHaveURL('/dashboard')
})

test('callback request failure can be retried without restarting OAuth', async ({ page }) => {
  let failed = true
  await page.route('**/api/auth/me', route => failed
    ? route.fulfill({ status: 503 }) : route.fulfill({ json: user }))
  await page.goto('/auth/callback')
  await expect(page.getByText("We couldn't verify your sign-in. Please try again.")).toBeVisible()
  failed = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page).toHaveURL('/dashboard')
  await expect(page.getByRole('heading', { name: user.displayName })).toBeVisible()
})

test('a hung session request times out and can be retried', async ({ page }) => {
  await sessionHint(page)
  await page.route('**/api/auth/me', () => {})
  await page.goto('/dashboard')
  await expect(page.getByText("We couldn't verify your session. Please try again.")).toBeVisible({ timeout: 15_000 })
  await page.unroute('**/api/auth/me')
  await page.route('**/api/auth/me', route => route.fulfill({ json: user }))
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { name: user.displayName })).toBeVisible()
})

test('logout failure preserves the authenticated dashboard and offers retry', async ({ page }) => {
  await sessionHint(page)
  await page.route('**/api/auth/me', route => route.fulfill({ json: user }))
  await page.route('**/api/auth/logout', route => route.fulfill({ status: 503 }))
  await page.goto('/dashboard')
  await page.getByRole('button', { name: 'Log out', exact: true }).click()
  await expect(page.getByText("We couldn't log you out. Please try again.")).toBeVisible()
  await expect(page.getByRole('heading', { name: user.displayName })).toBeVisible()
})
