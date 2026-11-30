import { expect, test, type Page } from '@playwright/test'
import type { IndexStatus, Repository } from '../lib/api'

test.setTimeout(60_000)

const repo: Repository = {
  id: '19f12f88-f367-4c91-a34d-bc85bfd39255', githubRepoId: 123,
  owner: 'octocat', name: 'codebase', fullName: 'octocat/codebase',
  description: 'Repository indexing test', isPrivate: true,
  defaultBranch: 'feature/a-very-long-branch-name-for-responsive-layout-testing',
  language: 'TypeScript', htmlUrl: 'https://github.com/octocat/codebase',
  indexStatus: 'PENDING', indexedAt: null, chunkCount: 0,
  filesTotal: 0, filesProcessed: 0, errorMessage: null,
}
const status = (indexStatus: IndexStatus, filesProcessed = 0, filesTotal = 10_000) => ({
  repositoryId: repo.id, indexStatus, filesProcessed, filesTotal,
  chunkCount: filesProcessed * 2, indexedAt: indexStatus === 'READY' ? new Date().toISOString() : null,
  errorMessage: indexStatus === 'FAILED' ? 'Internal provider error' : null,
})

async function dashboard(page: Page, initial = repo) {
  await page.context().addCookies([
    { name: 'acs_auth_cookie', value: '1', url: 'http://localhost:3000' },
    { name: 'ACA_SESSION', value: 'test-session', httpOnly: true, url: 'http://localhost:3000' },
  ])
  await page.route('**/api/auth/me', route => route.fulfill({ json: {
    id: '1', githubId: 123, githubUsername: 'octocat', displayName: 'Dashboard User', avatarUrl: null,
  } }))
  await page.route('**/api/repos?*', route => route.fulfill({ json: [initial] }))
  await page.route('**/api/auth/csrf', route => route.fulfill({ json: {
    token: 'test-csrf-token', headerName: 'X-CSRF-TOKEN',
  } }))
  await page.goto('/dashboard')
  await expect(page.getByRole('button', {
    name: initial.indexStatus === 'READY' ? 'Chat with octocat/codebase' : 'Index octocat/codebase', exact: true,
  })).toBeVisible({ timeout: 15_000 })
}

async function expectChatReady(page: Page) {
  const chat = page.getByRole('button', { name: 'Chat with octocat/codebase', exact: true })
  await expect(chat).toBeVisible({ timeout: 10_000 })
  await expect(chat).toBeEnabled()
  await expect(chat).toHaveText('Chat')
  await expect(page.getByRole('button', { name: 'Index octocat/codebase', exact: true })).toHaveCount(0)
  await expect(page).toHaveURL('/dashboard')
  return chat
}

test('authenticated POST shows progress, then Chat without navigation until explicitly clicked', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const chatRequests: string[] = []
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/chat/')) chatRequests.push(request.url())
  })
  let posts = 0
  let started = false
  let ready = false
  await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({
    json: status(ready ? 'READY' : started ? 'INDEXING' : 'PENDING', 250),
  }))
  await page.route(`**/api/repos/${repo.id}/index`, async route => {
    posts++
    expect(route.request().method()).toBe('POST')
    expect(route.request().headers()['x-csrf-token']).toBe('test-csrf-token')
    expect(route.request().headers().cookie).toContain('ACA_SESSION=test-session')
    started = true
    await route.fulfill({ status: 202, json: { ...repo, indexStatus: 'INDEXING', filesTotal: 10_000, filesProcessed: 250 } })
  })
  await dashboard(page)
  await page.getByRole('group', { name: 'Filter repositories by indexing status' })
    .getByRole('button', { name: 'New', exact: true }).click()
  const button = page.getByRole('button', { name: 'Index octocat/codebase', exact: true })
  await button.dblclick()
  await expect(page.getByRole('button', { name: 'Indexing octocat/codebase' })).toBeDisabled()
  await expect(page.getByRole('status').filter({ hasText: '250 of 10,000' })).toBeVisible()
  await expect(page).toHaveURL('/dashboard')
  await page.getByRole('group', { name: 'Filter repositories by indexing status' })
    .getByRole('button', { name: 'Indexing', exact: true }).click()
  ready = true
  const chat = await expectChatReady(page)
  await expect(page.getByRole('status').filter({ hasText: 'Indexing complete' })).toBeVisible()
  await page.waitForTimeout(2500)
  await expect(page).toHaveURL('/dashboard')
  expect(chatRequests).toEqual([])
  expect(posts).toBe(1)
  // Completion keeps the card available under New, but an explicit filter
  // change restores normal filtering of the now-ready repository.
  const filters = page.getByRole('group', { name: 'Filter repositories by indexing status' })
  await filters.getByRole('button', { name: 'Failed', exact: true }).click()
  await expect(chat).toHaveCount(0)
  await filters.getByRole('button', { name: 'Ready', exact: true }).click()
  await expect(chat).toBeVisible()
  await chat.click()
  await expect(page).toHaveURL(`/chat/${repo.id}`, { timeout: 45_000 })
  expect(errors).toEqual([])
})

for (const failure of ['network', '401', '403', '404', '500'] as const) {
  test(`POST ${failure} failure restores the button and exposes a helpful error`, async ({ page }) => {
    await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: status('PENDING') }))
    await page.route(`**/api/repos/${repo.id}/index`, route => failure === 'network'
      ? route.abort('failed') : route.fulfill({ status: Number(failure) }))
    await dashboard(page)
    await page.getByRole('button', { name: 'Index octocat/codebase', exact: true }).click()
    await expect(page.locator('p[role=alert]')).toContainText(
      failure === 'network' ? 'Connection interrupted' : failure === '401' ? 'session expired'
        : failure === '403' ? 'not authorized' : failure === '404' ? 'unavailable' : 'try again shortly')
    await expect(page.getByRole('button', { name: 'Index octocat/codebase', exact: true })).toBeEnabled()
    await expect(page).toHaveURL('/dashboard')
  })
}

test('lost POST response can resume an existing job without reposting', async ({ page }) => {
  let posts = 0
  let started = false
  let ready = false
  await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({
    json: status(ready ? 'READY' : started ? 'INDEXING' : 'PENDING'),
  }))
  await page.route(`**/api/repos/${repo.id}/index`, route => {
    posts++
    started = true
    return route.abort('failed')
  })
  await dashboard(page)
  const button = page.getByRole('button', { name: 'Index octocat/codebase', exact: true })
  await button.click()
  await expect(page.locator('p[role=alert]')).toBeVisible()
  await button.click()
  await expect(page.getByRole('button', { name: 'Indexing octocat/codebase' })).toBeDisabled()
  ready = true
  await expectChatReady(page)
  expect(posts).toBe(1)
})

test('retry offers Chat without navigating when the completed POST response was lost', async ({ page }) => {
  test.setTimeout(90_000)
  let ready = false
  let posts = 0
  await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: status(ready ? 'READY' : 'PENDING') }))
  await page.route(`**/api/repos/${repo.id}/index`, route => {
    posts++
    ready = true
    return route.abort('failed')
  })
  await dashboard(page)
  const button = page.getByRole('button', { name: 'Index octocat/codebase', exact: true })
  await button.click()
  await expect(page.locator('p[role=alert]')).toContainText('Connection interrupted')
  await button.click()
  await expectChatReady(page)
  expect(posts).toBe(1)
})

test('an already indexed repository offers Chat on load and reload without another POST', async ({ page }) => {
  const oldStatus = status('READY')
  let posts = 0
  await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: oldStatus }))
  await page.route(`**/api/repos/${repo.id}/index`, route => {
    posts++
    return route.fulfill({ status: 403 })
  })
  await dashboard(page, { ...repo, indexStatus: 'READY', indexedAt: oldStatus.indexedAt })
  await expectChatReady(page)
  await page.reload()
  const chat = await expectChatReady(page)
  expect(posts).toBe(0)
  await chat.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(`/chat/${repo.id}`, { timeout: 45_000 })
})

test('a polling interruption restores controls and retry resumes monitoring', async ({ page }) => {
  let reads = 0
  let interrupted = true
  let posts = 0
  let ready = false
  await page.route(`**/api/repos/${repo.id}/status`, route => {
    reads++
    if (reads > 1 && interrupted) return route.abort('failed')
    return route.fulfill({ json: status(ready ? 'READY' : 'INDEXING') })
  })
  await page.route(`**/api/repos/${repo.id}/index`, route => { posts++; return route.abort() })
  await dashboard(page, { ...repo, indexStatus: 'INDEXING' })
  await page.getByRole('button', { name: 'Index octocat/codebase', exact: true }).click()
  await expect(page.locator('p[role=alert]')).toContainText('Connection interrupted')
  interrupted = false
  await page.getByRole('button', { name: 'Index octocat/codebase', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Indexing octocat/codebase' })).toBeDisabled()
  ready = true
  await expectChatReady(page)
  expect(posts).toBe(0)
})

test('a hung POST times out with an actionable retry', async ({ page }) => {
  await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: status('PENDING') }))
  await page.route(`**/api/repos/${repo.id}/index`, () => {})
  await dashboard(page)
  await page.getByRole('button', { name: 'Index octocat/codebase', exact: true }).click()
  await expect(page.locator('p[role=alert]')).toContainText('request timed out', { timeout: 15_000 })
  await expect(page.getByRole('button', { name: 'Index octocat/codebase', exact: true })).toBeEnabled()
})

test('another tab claiming the job resumes polling after conflict', async ({ page }) => {
  let started = false
  let ready = false
  await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: status(ready ? 'READY' : started ? 'INDEXING' : 'PENDING') }))
  await page.route(`**/api/repos/${repo.id}/index`, route => {
    started = true
    return route.fulfill({ status: 409 })
  })
  await dashboard(page)
  await page.getByRole('button', { name: 'Index octocat/codebase', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'files processed' })).toBeVisible()
  ready = true
  await expectChatReady(page)
})

test('server indexing failure never redirects and can be retried', async ({ page }) => {
  let started = false
  await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: status(started ? 'FAILED' : 'PENDING') }))
  await page.route(`**/api/repos/${repo.id}/index`, route => {
    started = true
    return route.fulfill({ status: 202, json: { ...repo, indexStatus: 'INDEXING' } })
  })
  await dashboard(page)
  await page.getByRole('button', { name: 'Index octocat/codebase', exact: true }).click()
  await expect(page.locator('p[role=alert]')).toContainText('Repository indexing failed')
  await expect(page.locator('p[role=alert]')).not.toContainText('Internal provider')
  await expect(page.getByRole('button', { name: 'Index octocat/codebase', exact: true })).toBeEnabled()
  await expect(page).toHaveURL('/dashboard')
})

test('large jobs keep loading beyond the per-request timeout', async ({ page }) => {
  let started = false
  let ready = false
  await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: status(ready ? 'READY' : started ? 'INDEXING' : 'PENDING', 5000) }))
  await page.route(`**/api/repos/${repo.id}/index`, route => {
    started = true
    return route.fulfill({ status: 202, json: { ...repo, indexStatus: 'INDEXING', filesTotal: 10_000, filesProcessed: 5000 } })
  })
  await dashboard(page)
  await page.getByRole('button', { name: 'Index octocat/codebase', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: '5,000 of 10,000' })).toBeVisible()
  await page.waitForTimeout(11_000)
  await expect(page.getByRole('button', { name: 'Indexing octocat/codebase' })).toBeDisabled()
  ready = true
  await expectChatReady(page)
})

test('mobile loading feedback fits and remains disabled during indexing', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 })
  await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: status('INDEXING', 1250) }))
  await dashboard(page, { ...repo, indexStatus: 'INDEXING' })
  await page.getByRole('button', { name: 'Index octocat/codebase', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Indexing octocat/codebase' })).toBeDisabled()
  await expect(page.getByRole('status').filter({ hasText: '1,250 of 10,000' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ path: 'test-results/index-card-mobile-loading.png', fullPage: true })
})

for (const width of [320, 390, 768, 1024, 1440]) {
  test(`indexing becomes Chat without navigation at ${width}px until activated`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    if (width === 390) await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
    let started = false
    let ready = false
    let posts = 0
    await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({
      json: status(ready ? 'READY' : started ? 'INDEXING' : 'PENDING', 250),
    }))
    await page.route(`**/api/repos/${repo.id}/index`, route => {
      started = true
      posts++
      return route.fulfill({ status: 202, json: { ...repo, indexStatus: 'INDEXING', filesTotal: 10_000, filesProcessed: 250 } })
    })
    await dashboard(page)
    await page.getByRole('button', { name: 'Index octocat/codebase', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Indexing octocat/codebase' })).toBeDisabled()
    await expect(page.getByRole('status').filter({ hasText: '250 of 10,000' })).toBeVisible()
    await expect(page).toHaveURL('/dashboard')
    ready = true
    const chat = await expectChatReady(page)
    const cardBox = (await page.locator('[data-slot="card"]').filter({ has: chat }).boundingBox())!
    const chatBox = (await chat.boundingBox())!
    expect(chatBox.x).toBeGreaterThanOrEqual(cardBox.x)
    expect(chatBox.x + chatBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width)
    expect(chatBox.height).toBeGreaterThanOrEqual(36)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.screenshot({ path: `test-results/chat-ready-${width}.png`, fullPage: true })
    if (width === 390) {
      await chat.focus()
      await page.keyboard.press('Space')
    } else {
      await chat.click()
    }
    await expect(page).toHaveURL(`/chat/${repo.id}`, { timeout: 45_000 })
    expect(posts).toBe(1)
  })

  test(`card actions fit at ${width}px including error feedback`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: status('PENDING') }))
    await page.route(`**/api/repos/${repo.id}/index`, route => route.fulfill({ status: 403 }))
    await dashboard(page)
    const button = page.getByRole('button', { name: 'Index octocat/codebase', exact: true })
    const card = page.locator('[data-slot="card"]').filter({ has: button })
    const assertFits = async () => {
      const cardBox = (await card.boundingBox())!
      const box = (await button.boundingBox())!
      expect(box.width).toBeGreaterThan(50)
      expect(box.height).toBeGreaterThanOrEqual(36)
      expect(box.x).toBeGreaterThanOrEqual(cardBox.x)
      expect(box.x + box.width).toBeLessThanOrEqual(cardBox.x + cardBox.width)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    }
    await assertFits()
    await button.click()
    await expect(page.locator('p[role=alert]')).toBeVisible()
    await assertFits()
    await page.screenshot({ path: `test-results/index-card-${width}.png`, fullPage: true })
  })
}
