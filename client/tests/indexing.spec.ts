import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import type { ChatMessage, IndexStatus, IndexStatusResponse, Repository } from '../lib/api'

test.setTimeout(60_000)
export const repo: Repository = {
  id: '19f12f88-f367-4c91-a34d-bc85bfd39255', githubRepoId: 123,
  owner: 'octocat', name: 'codebase', fullName: 'octocat/codebase',
  description: 'Repository indexing test', isPrivate: true,
  defaultBranch: 'feature/a-very-long-branch-name-for-responsive-layout-testing',
  language: 'TypeScript', htmlUrl: 'https://github.com/octocat/codebase',
  indexStatus: 'PENDING', indexedAt: null, chunkCount: 0,
  filesTotal: 0, filesProcessed: 0, errorMessage: null,
}
const chatPath = `/chat/${repo.id}`
const session = { id: 'session-1', repositoryId: repo.id, title: 'Architecture discussion', createdAt: '2026-11-30T10:00:00Z' }
const userMessage: ChatMessage = { id: 'user-1', role: 'USER', content: 'Explain the architecture', citations: [], createdAt: session.createdAt }
const assistantMessage: ChatMessage = { id: 'ai-1', role: 'ASSISTANT', content: 'The **API** lives in `src/api.ts`.\n\n```ts\nexport const api = {}\n```', citations: [{ filePath: 'src/api.ts', startLine: 1, endLine: 4, language: 'typescript' }], createdAt: session.createdAt }

function progress(indexStatus: IndexStatus, filesProcessed = 0, filesTotal = 100, indexingStage?: IndexStatusResponse['indexingStage']): IndexStatusResponse {
  return { repositoryId: repo.id, indexStatus, filesProcessed, filesTotal, chunkCount: filesProcessed * 2,
    indexedAt: indexStatus === 'READY' ? session.createdAt : null,
    errorMessage: indexStatus === 'FAILED' ? 'private provider details' : null,
    currentFile: indexStatus === 'INDEXING' && filesProcessed < filesTotal ? `src/file-${filesProcessed}.ts` : null,
    indexingStage: indexingStage ?? (indexStatus === 'READY' ? 'COMPLETE' : 'PROCESSING') }
}

async function setup(page: Page, initial = repo) {
  await page.context().addCookies([
    { name: 'acs_auth_cookie', value: '1', url: 'http://localhost:3000' },
    { name: 'ACA_SESSION', value: 'test-session', httpOnly: true, url: 'http://localhost:3000' },
  ])
  await page.route('**/api/**', route => route.fulfill({ status: 404 }))
  await page.route('**/api/auth/me', route => route.fulfill({ json: { id: '1', githubId: 123, githubUsername: 'octocat', displayName: 'Dashboard User', avatarUrl: null } }))
  await page.route('**/api/auth/csrf', route => route.fulfill({ json: { token: 'csrf-token', headerName: 'X-CSRF-TOKEN' } }))
  await page.route('**/api/repos?*', route => route.fulfill({ json: [initial] }))
  await page.route(`**/api/repos/${repo.id}`, route => route.fulfill({ json: initial }))
  await page.route('**/api/chat/sessions?*', route => route.fulfill({ json: [] }))
}
async function ready(page: Page) {
  await expect(page.getByRole('status').filter({ hasText: 'Ready' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Message repository' })).toBeEnabled()
}
async function clickIndex(page: Page) {
  await page.goto('/dashboard')
  await page.getByRole('button', { name: /^(Index|View progress for) octocat\/codebase$/ }).click()
  await expect(page).toHaveURL(chatPath, { timeout: 45_000 })
  await expect(page.getByRole('heading', { level: 1, name: repo.fullName })).toBeVisible()
}
function event(name: string, data: unknown) { return `event: ${name}\r\ndata: ${typeof data === 'string' && name === 'done' ? data : JSON.stringify(data)}\r\n\r\n` }

for (const size of [0, 1, 12, 10_000]) {
  test(`redirects immediately, tracks ${size} files and unlocks only after READY`, async ({ page }) => {
    await setup(page)
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    let state = progress('PENDING', 0, 0, 'DISCOVERING')
    let posts = 0
    await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: state }))
    await page.route(`**/api/repos/${repo.id}/index`, async route => {
      posts++
      expect(route.request().method()).toBe('POST')
      expect(route.request().headers()['x-csrf-token']).toBe('csrf-token')
      expect(route.request().headers().cookie).toContain('ACA_SESSION=test-session')
      state = progress('INDEXING', 0, 0, 'DISCOVERING')
      await route.fulfill({ status: 202, json: { ...repo, indexStatus: 'INDEXING' } })
    })
    await clickIndex(page)
    await expect(page.getByRole('textbox', { name: 'Message repository' })).toBeDisabled()
    await expect(page.getByText('Chat becomes available after indexing completes successfully.')).toBeVisible()
    await expect.poll(() => posts).toBe(1)
    const processed = Math.floor(size / 2)
    state = progress('INDEXING', processed, size, 'PROCESSING')
    if (size) {
      await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', `${Math.floor(processed / size * 100)}`)
      await expect(page.getByText(`Processing: src/file-${processed}.ts`)).toBeVisible()
      await expect(page.getByRole('status').filter({ hasText: `${processed.toLocaleString()} of ${size.toLocaleString()}` })).toBeVisible()
    }
    state = progress('INDEXING', size, size, 'FINALIZING')
    await expect(page.getByText('Saving embeddings and finalizing the index…')).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Message repository' })).toBeDisabled()
    if (size) await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '99')
    state = progress('READY', size, size)
    await ready(page)
    await expect(page.getByRole('progressbar')).toHaveCount(0)
    expect(posts).toBe(1)
    expect(errors).toEqual([])
  })
}

for (const failure of ['network', '401', '403', '404', '500'] as const) {
  test(`index POST ${failure} exposes an error on the chat page and supports retry`, async ({ page }) => {
    await setup(page)
    let state = progress('PENDING')
    let failed = true
    await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: state }))
    await page.route(`**/api/repos/${repo.id}/index`, route => {
      if (failed) return failure === 'network' ? route.abort('failed') : route.fulfill({ status: Number(failure) })
      state = progress('READY', 100)
      return route.fulfill({ status: 202, json: { ...repo, ...state, id: repo.id } })
    })
    await clickIndex(page)
    await expect(page.getByRole('main').getByRole('alert')).toContainText(failure === 'network' ? 'Connection interrupted' : failure === '401' ? 'session expired' : failure === '403' ? 'not authorized' : failure === '404' ? 'unavailable' : 'try again shortly')
    await expect(page.getByRole('textbox', { name: 'Message repository' })).toBeDisabled()
    failed = false
    await page.getByRole('button', { name: 'Retry indexing' }).click()
    await ready(page)
    await expect(page).toHaveURL(chatPath, { timeout: 45_000 })
  })
}

test('lost POST response resumes the existing job without posting again', async ({ page }) => {
  await setup(page)
  let state = progress('PENDING')
  let posts = 0
  await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: state }))
  await page.route(`**/api/repos/${repo.id}/index`, route => { posts++; state = progress('INDEXING', 20); return route.abort('failed') })
  await clickIndex(page)
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Connection interrupted')
  await page.getByRole('button', { name: 'Retry indexing' }).click()
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '20')
  state = progress('READY', 100)
  await ready(page)
  expect(posts).toBe(1)
})

test('conflict from another tab resumes polling', async ({ page }) => {
  await setup(page)
  let state = progress('PENDING')
  await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: state }))
  await page.route(`**/api/repos/${repo.id}/index`, route => { state = progress('INDEXING', 50); return route.fulfill({ status: 409 }) })
  await clickIndex(page)
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50')
  state = progress('READY', 100)
  await ready(page)
})

test('polling interruption locks chat and retry reconnects without reindexing', async ({ page }) => {
  await setup(page, { ...repo, indexStatus: 'INDEXING' })
  let failed = false
  let state = progress('INDEXING', 25)
  let posts = 0
  await page.route(`**/api/repos/${repo.id}/index`, route => { posts++; return route.fulfill({ status: 500 }) })
  await page.route(`**/api/repos/${repo.id}/status`, route => failed ? route.abort('failed') : route.fulfill({ json: state }))
  await clickIndex(page)
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25')
  failed = true
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Connection interrupted')
  failed = false
  state = progress('READY', 100)
  await page.getByRole('button', { name: 'Retry indexing' }).click()
  await ready(page)
  expect(posts).toBe(0)
})

test('FAILED status stays locked and retry starts a fresh job without exposing provider details', async ({ page }) => {
  await setup(page, { ...repo, indexStatus: 'FAILED' })
  let state = progress('FAILED', 50)
  let posts = 0
  await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: state }))
  await page.route(`**/api/repos/${repo.id}/index`, route => { posts++; state = progress('INDEXING', 0); return route.fulfill({ status: 202, json: { ...repo, indexStatus: 'INDEXING' } }) })
  await clickIndex(page)
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Repository indexing failed')
  await expect(page.getByRole('main').getByRole('alert')).not.toContainText('private provider')
  expect(posts).toBe(0)
  await page.getByRole('button', { name: 'Retry indexing' }).click()
  await expect.poll(() => posts).toBe(1)
  state = progress('READY', 100)
  await ready(page)
})

test('deep links and reload resume indexing, and READY never submits another index request', async ({ page }) => {
  await setup(page)
  let state = progress('INDEXING', 80)
  let posts = 0
  await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: state }))
  await page.route(`**/api/repos/${repo.id}/index`, route => { posts++; return route.abort() })
  await page.goto(chatPath)
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '80')
  await page.reload()
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '80')
  state = progress('READY', 100)
  await ready(page)
  await page.reload()
  await ready(page)
  expect(posts).toBe(0)
})

test('hung index request times out and restores retry', async ({ page }) => {
  await setup(page)
  await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: progress('PENDING') }))
  await page.route(`**/api/repos/${repo.id}/index`, () => {})
  await clickIndex(page)
  await expect(page.getByRole('main').getByRole('alert')).toContainText('request timed out', { timeout: 15_000 })
  await expect(page.getByRole('button', { name: 'Retry indexing' })).toBeEnabled()
})

test('large jobs remain active beyond a single request timeout', async ({ page }) => {
  await setup(page)
  let state = progress('INDEXING', 5000, 10000)
  await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: state }))
  await page.goto(chatPath)
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50')
  await page.waitForTimeout(11000)
  await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Message repository' })).toBeDisabled()
  state = progress('READY', 10000, 10000)
  await ready(page)
})

test('missing repository offers retry without starting indexing', async ({ page }) => {
  await setup(page)
  await page.route(`**/api/repos/${repo.id}`, route => route.fulfill({ status: 404 }))
  await page.goto(chatPath)
  await expect(page.getByRole('main').getByRole('alert')).toContainText('unavailable')
  await expect(page.getByRole('button', { name: 'Retry repository' })).toBeEnabled()
  await expect(page.getByRole('textbox')).toHaveCount(0)
})

test('mismatched status context never unlocks another repository', async ({ page }) => {
  await setup(page)
  await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: { ...progress('READY'), repositoryId: 'another-repo' } }))
  await page.goto(chatPath)
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Unexpected repository')
  await expect(page.getByRole('textbox')).toBeDisabled()
})

for (const width of [320, 390, 768, 1024, 1440]) {
  test(`indexing, errors and interactive chat fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    if (width === 390) await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
    await setup(page)
    let state = progress('INDEXING', 50)
    await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: state }))
    await clickIndex(page)
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await expect(page.getByRole('progressbar')).toBeVisible()
    await fits()
    await page.screenshot({ path: `test-results/indexing-${width}.png`, fullPage: true, animations: 'disabled' })
    state = progress('FAILED', 50)
    await expect(page.getByRole('main').getByRole('alert')).toBeVisible()
    await fits()
    state = progress('READY', 100)
    await page.getByRole('button', { name: 'Retry indexing' }).click()
    await ready(page)
    const input = page.getByRole('textbox', { name: 'Message repository' })
    await input.fill('Test\nsecond line')
    await expect(page.getByRole('button', { name: 'Send message' })).toBeEnabled()
    const box = (await page.getByRole('button', { name: 'Send message' }).boundingBox())!
    expect(box.height).toBeGreaterThanOrEqual(44)
    expect(box.width).toBeGreaterThanOrEqual(44)
    await fits()
    await page.screenshot({ path: `test-results/chat-${width}.png`, fullPage: true, animations: 'disabled' })
  })
}

test('chat creates a repository session, sends with CSRF, renders markdown and references, and restores history', async ({ page }) => {
  await setup(page)
  await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: progress('READY', 100) }))
  let created = false
  let saved: ChatMessage[] = []
  await page.route('**/api/chat/sessions?*', route => { expect(new URL(route.request().url()).searchParams.get('repositoryId')).toBe(repo.id); return route.fulfill({ json: created ? [session] : [] }) })
  await page.route('**/api/chat/sessions', route => {
    expect(route.request().postDataJSON().repositoryId).toBe(repo.id)
    expect(route.request().headers()['x-csrf-token']).toBe('csrf-token')
    created = true
    return route.fulfill({ json: session })
  })
  await page.route(`**/api/chat/sessions/${session.id}`, route => route.fulfill({ json: saved }))
  await page.route(`**/api/chat/sessions/${session.id}/messages`, route => {
    expect(route.request().headers()['x-csrf-token']).toBe('csrf-token')
    expect(route.request().headers().cookie).toContain('ACA_SESSION=test-session')
    expect(route.request().postDataJSON()).toEqual({ content: userMessage.content })
    saved = [userMessage, assistantMessage]
    return route.fulfill({ contentType: 'text/event-stream', body: event('user_message', userMessage) + event('token', 'The **API**') + event('assistant_message', assistantMessage) + event('done', '[DONE]') })
  })
  await page.goto(chatPath)
  await ready(page)
  const input = page.getByRole('textbox', { name: 'Message repository' })
  await expect(page.getByRole('button', { name: 'Send message' })).toBeDisabled()
  await input.fill(userMessage.content)
  await input.press('Enter')
  await expect(page.getByRole('article', { name: 'AI response' })).toContainText('API')
  await expect(page.getByRole('article', { name: 'Your message' })).toHaveCount(1)
  await expect(page.locator('strong')).toContainText('API')
  await expect(page.getByRole('link', { name: /src\/api.ts:1/ })).toHaveAttribute('href', /feature%2Fa-very-long.*src\/api.ts#L1-L4/)
  await expect(input).toHaveValue('')
  await page.reload()
  await ready(page)
  await expect(page.getByRole('article', { name: 'AI response' })).toBeVisible()
  await page.getByRole('button', { name: 'New conversation' }).click()
  await expect(page.getByRole('article')).toHaveCount(0)
  await page.getByRole('button', { name: `Open conversation: ${session.title}`, exact: true }).click()
  await expect(page.getByRole('article', { name: 'AI response' })).toBeVisible()
})

for (const failure of ['http', 'event', 'truncated', 'invalid-json']) {
  test(`AI ${failure} failure releases loading and preserves input`, async ({ page }) => {
    await setup(page)
    await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: progress('READY') }))
    await page.route('**/api/chat/sessions?*', route => route.fulfill({ json: [session] }))
    await page.route(`**/api/chat/sessions/${session.id}`, route => route.fulfill({ json: [] }))
    await page.route(`**/api/chat/sessions/${session.id}/messages`, route => failure === 'http' ? route.fulfill({ status: 429 }) : route.fulfill({ contentType: 'text/event-stream', body: failure === 'event' ? event('error', 'secret provider details') : failure === 'invalid-json' ? 'event: token\ndata: invalid-json\n\n' : event('token', 'Partial reply') }))
    await page.goto(chatPath)
    await ready(page)
    const input = page.getByRole('textbox', { name: 'Message repository' })
    await input.fill('Question to retry')
    await page.getByRole('button', { name: 'Send message' }).click()
    await expect(page.getByRole('main').getByRole('alert')).toBeVisible()
    await expect(page.getByRole('main').getByRole('alert')).not.toContainText('secret provider')
    await expect(input).toBeEnabled()
    await expect(input).toHaveValue('Question to retry')
    await expect(page.getByRole('button', { name: 'Send message' })).toBeEnabled()
  })
}

test('history loading failure has an explicit retry and prevents sending into missing context', async ({ page }) => {
  await setup(page)
  await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: progress('READY') }))
  let failed = true
  await page.route('**/api/chat/sessions?*', route => failed ? route.fulfill({ status: 503 }) : route.fulfill({ json: [] }))
  await page.goto(chatPath)
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Message repository' })).toBeDisabled()
  failed = false
  await page.getByRole('button', { name: 'Retry conversation' }).click()
  await ready(page)
})

test('message input and conversation controls stay locked while AI responds; Shift+Enter adds a line', async ({ page }) => {
  await setup(page)
  await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: progress('READY') }))
  await page.route('**/api/chat/sessions?*', route => route.fulfill({ json: [session] }))
  await page.route(`**/api/chat/sessions/${session.id}`, route => route.fulfill({ json: [] }))
  let release!: () => void
  const wait = new Promise<void>(resolve => { release = resolve })
  await page.route(`**/api/chat/sessions/${session.id}/messages`, async route => {
    await wait
    await route.fulfill({ contentType: 'text/event-stream', body: event('user_message', userMessage) + event('assistant_message', assistantMessage) + event('done', '[DONE]') })
  })
  await page.goto(chatPath)
  await ready(page)
  const input = page.getByRole('textbox', { name: 'Message repository' })
  await input.fill('Question')
  await input.press('Shift+Enter')
  await expect(input).toHaveValue('Question\n')
  await input.fill(userMessage.content)
  await input.press('Enter')
  try {
    await expect(page.getByRole('status').filter({ hasText: 'AI is responding' })).toBeVisible()
    await expect(input).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Send message' })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'New conversation' })).toBeDisabled()
    await expect(page.getByRole('button', { name: `Open conversation: ${session.title}`, exact: true })).toBeDisabled()
  } finally { release() }
  await expect(page.getByRole('article', { name: 'AI response' })).toBeVisible()
  await expect(input).toBeEnabled()
})

test('ready repository opens via keyboard without posting an index job', async ({ page }) => {
  await setup(page, { ...repo, indexStatus: 'READY' })
  let posts = 0
  await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: progress('READY') }))
  await page.route(`**/api/repos/${repo.id}/index`, route => { posts++; return route.abort() })
  await page.goto('/dashboard')
  await page.getByRole('button', { name: 'Chat with octocat/codebase', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(chatPath, { timeout: 45_000 })
  await ready(page)
  expect(posts).toBe(0)
})

test('reopening a repository verifies READY again before exposing cached chat', async ({ page }) => {
  await setup(page, { ...repo, indexStatus: 'READY' })
  let state = progress('READY')
  await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: state }))
  await page.goto(chatPath)
  await ready(page)
  await page.getByRole('link', { name: 'Back to repositories' }).click()
  state = progress('INDEXING', 20)
  await page.getByRole('button', { name: 'Chat with octocat/codebase', exact: true }).click()
  await expect(page).toHaveURL(chatPath, { timeout: 45_000 })
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '20')
  await expect(page.getByRole('textbox', { name: 'Message repository' })).toBeDisabled()
})

test('switching repositories keeps navigation and indexing context isolated', async ({ page }) => {
  const second = { ...repo, id: '5295a1f0-3ad1-4f22-a4f9-d229791f7dd1', owner: 'another', name: 'project', fullName: 'another/project' }
  await setup(page)
  await page.route('**/api/repos?*', route => route.fulfill({ json: [repo, second] }))
  await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: progress('INDEXING', 10) }))
  await page.route(`**/api/repos/${second.id}`, route => route.fulfill({ json: second }))
  await page.route(`**/api/repos/${second.id}/status`, route => route.fulfill({ json: { ...progress('INDEXING', 75), repositoryId: second.id } }))
  await clickIndex(page)
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '10')
  await page.getByRole('link', { name: 'Back to repositories' }).click()
  await page.getByRole('button', { name: 'Index another/project', exact: true }).click()
  await expect(page).toHaveURL(`/chat/${second.id}`, { timeout: 45_000 })
  await expect(page.getByRole('heading', { level: 1, name: second.fullName })).toBeVisible()
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '75')
})

for (const width of [390, 1440]) {
  test(`indexing, error and chat screens pass WCAG checks at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    if (width === 390) await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
    await setup(page)
    let state = progress('INDEXING', 50)
    await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: state }))
    await page.goto(chatPath)
    const check = async () => {
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
      expect(results.violations).toEqual([])
    }
    await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50')
    await check()
    state = progress('FAILED', 50)
    await expect(page.getByRole('main').getByRole('alert')).toBeVisible()
    await check()
    state = progress('READY', 100)
    await page.getByRole('button', { name: 'Retry indexing' }).click()
    await ready(page)
    await check()
    await page.getByRole('textbox', { name: 'Message repository' }).fill('A question')
    await page.getByRole('button', { name: 'Send message' }).focus()
    await expect(page.getByRole('button', { name: 'Send message' })).toBeFocused()
    await page.setViewportSize({ width, height: 600 })
    const inputBox = (await page.getByRole('textbox', { name: 'Message repository' }).boundingBox())!
    expect(inputBox.y + inputBox.height).toBeLessThanOrEqual(600)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
}

test('an index response that remains pending provides an actionable retry', async ({ page }) => {
  await setup(page)
  await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: progress('PENDING') }))
  await page.route(`**/api/repos/${repo.id}/index`, route => route.fulfill({ status: 202, json: repo }))
  await clickIndex(page)
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Indexing did not start')
  await expect(page.getByRole('button', { name: 'Retry indexing' })).toBeEnabled()
  await expect(page.getByRole('textbox', { name: 'Message repository' })).toBeDisabled()
})
