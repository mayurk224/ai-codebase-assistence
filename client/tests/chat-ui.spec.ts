import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import type { ChatMessage, ChatSession, Repository } from '../lib/api'

test.setTimeout(60_000)
const repo: Repository = {
  id: '19f12f88-f367-4c91-a34d-bc85bfd39255', githubRepoId: 123, owner: 'octocat', name: 'codebase', fullName: 'octocat/codebase',
  description: null, isPrivate: true, defaultBranch: 'main', language: 'TypeScript', htmlUrl: null,
  indexStatus: 'READY', indexedAt: '2026-11-30T10:00:00Z', chunkCount: 100, filesTotal: 50, filesProcessed: 50, errorMessage: null,
}
const sessions: ChatSession[] = [
  { id: 'one', repositoryId: repo.id, title: 'Architecture discussion', createdAt: '2026-11-29T10:00:00Z', lastMessagePreview: 'The API delegates requests to the service layer.', lastMessageAt: '2026-11-30T11:00:00Z' },
  { id: 'two', repositoryId: repo.id, title: 'Authentication flow', createdAt: '2026-11-28T09:00:00Z', lastMessagePreview: 'Authentication uses a GitHub session cookie.', lastMessageAt: '2026-11-29T09:30:00Z' },
]
const initialMessages: ChatMessage[] = [
  { id: 'u1', role: 'USER', content: 'Where is the API?', citations: [], createdAt: '2026-11-30T10:00:00Z' },
  { id: 'a1', role: 'ASSISTANT', content: 'The **API** is in `src/api.ts`.\n\n```ts\nexport const api = {}\n```', citations: [{ filePath: 'src/api.ts', startLine: 1, endLine: 3, language: 'ts' }], createdAt: '2026-11-30T10:01:00Z' },
]
const path = `/chat/${repo.id}`
const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${event === 'done' ? '[DONE]' : JSON.stringify(data)}\n\n`

async function setup(page: Page, history = initialMessages) {
  page.on('pageerror', error => console.error('[chat-ui] Browser error:', error.message))
  await page.context().addCookies([{ name: 'acs_auth_cookie', value: '1', url: 'http://localhost:3000' }])
  await page.route('**/api/**', route => route.fulfill({ status: 404 }))
  await page.route('**/api/auth/me', route => route.fulfill({ json: { id: 'user', githubId: 1, githubUsername: 'octocat', displayName: 'Octocat', avatarUrl: null } }))
  await page.route('**/api/auth/csrf', route => route.fulfill({ json: { token: 'csrf', headerName: 'X-CSRF-TOKEN' } }))
  await page.route(`**/api/repos/${repo.id}`, route => route.fulfill({ json: repo }))
  await page.route(`**/api/repos/${repo.id}/status`, route => route.fulfill({ json: { ...repo, repositoryId: repo.id, indexingStage: 'COMPLETE' } }))
  await page.route('**/api/chat/sessions?*', route => route.fulfill({ json: sessions }))
  await page.route('**/api/chat/sessions/one', route => route.fulfill({ json: history }))
  await page.route('**/api/chat/sessions/two', route => route.fulfill({ json: [{ ...initialMessages[0], id: 'u2', content: 'Explain GitHub authentication' }] }))
}
async function open(page: Page) {
  await page.goto(path)
  await expect(page.getByRole('textbox', { name: 'Message repository' })).toBeEnabled({ timeout: 30_000 })
}

test('fixed sidebar loads previews, timestamps and active state; keyboard switches conversations', async ({ page }) => {
  await setup(page)
  await open(page)
  const sidebar = page.getByRole('complementary', { name: 'Chat history' })
  await expect(sidebar).toBeVisible()
  expect(await sidebar.evaluate(el => getComputedStyle(el).position)).toBe('fixed')
  await expect(sidebar.getByText(sessions[0].lastMessagePreview!)).toBeVisible()
  await expect(sidebar.locator('time').first()).toHaveAttribute('datetime', sessions[0].lastMessageAt!)
  const first = sidebar.getByRole('button', { name: `Open conversation: ${sessions[0].title}` })
  const second = sidebar.getByRole('button', { name: `Open conversation: ${sessions[1].title}` })
  await expect(first).toHaveAttribute('aria-current', 'page')
  await first.focus()
  await page.keyboard.press('ArrowDown')
  await expect(second).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(second).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('article', { name: 'Your message' })).toContainText('Explain GitHub authentication')
  await second.press('Home')
  await expect(first).toBeFocused()
  await first.press('Enter')
  await expect(page.getByRole('article', { name: 'AI response' }).locator('strong')).toHaveText('API')
  await expect(page.getByRole('link', { name: /src\/api.ts:1/ })).toBeVisible()
  await page.reload()
  await expect(first).toHaveAttribute('aria-current', 'page')
})

test('mobile drawer traps focus, closes with Escape and restores the trigger', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await setup(page)
  await open(page)
  const trigger = page.getByRole('button', { name: 'Chat history', exact: true })
  await expect(page.getByRole('complementary', { name: 'Chat history' })).toBeHidden()
  await trigger.click()
  const drawer = page.getByRole('dialog', { name: 'Chat history' })
  await expect(drawer).toBeVisible()
  await expect(drawer.getByText(sessions[1].lastMessagePreview!)).toBeVisible()
  await page.keyboard.press('Shift+Tab')
  expect(await drawer.evaluate(el => el.contains(document.activeElement))).toBe(true)
  await page.keyboard.press('Escape')
  await expect(drawer).toBeHidden()
  await expect(trigger).toBeFocused()
  await trigger.click()
  await drawer.getByRole('button', { name: `Open conversation: ${sessions[1].title}` }).click()
  await expect(drawer).toBeHidden()
  await expect(page.getByRole('article', { name: 'Your message' })).toContainText('Explain GitHub authentication')
})

test('shadcn bubbles format messages and text attachments are sent, removable, and validated', async ({ page }) => {
  await setup(page)
  let sent = ''
  let history = initialMessages
  await page.route('**/api/chat/sessions/one', route => route.fulfill({ json: history }))
  await page.route('**/api/chat/sessions/one/messages', route => {
    sent = route.request().postDataJSON().content
    expect(route.request().headers()['x-csrf-token']).toBe('csrf')
    const user: ChatMessage = { ...initialMessages[0], id: 'attached-user', content: sent }
    const assistant: ChatMessage = { ...initialMessages[1], id: 'attached-ai', content: 'The attached file exports `answer`.' }
    history = [...history, user, assistant]
    return route.fulfill({ contentType: 'text/event-stream', body: sse('user_message', user) + sse('token', 'The attached') + sse('assistant_message', assistant) + sse('done', null) })
  })
  await open(page)
  await expect(page.getByRole('article', { name: 'Your message' }).locator('[data-slot="message"]')).toHaveAttribute('data-align', 'end')
  await expect(page.getByRole('article', { name: 'AI response' }).locator('[data-slot="bubble"]')).toHaveAttribute('data-variant', 'outline')
  await expect(page.locator('[data-slot="input-group"]')).toBeVisible()
  const files = page.locator('input[type="file"]')
  await files.setInputFiles({ name: 'diagram.pdf', mimeType: 'application/pdf', buffer: Buffer.from('binary') })
  await expect(page.getByRole('main').getByRole('alert')).toContainText('supported text or code file')
  await files.setInputFiles({ name: 'large.txt', mimeType: 'text/plain', buffer: Buffer.alloc(65 * 1024, 'a') })
  await expect(page.getByRole('main').getByRole('alert')).toContainText('64 KB')
  await files.setInputFiles({ name: 'context.ts', mimeType: 'text/plain', buffer: Buffer.from('export const answer = 42;') })
  await expect(page.getByRole('button', { name: 'Remove attachment context.ts' })).toBeVisible()
  await page.getByRole('button', { name: 'Remove attachment context.ts' }).click()
  await expect(page.locator('[data-slot="attachment"]')).toHaveCount(0)
  await files.setInputFiles({ name: 'context.ts', mimeType: 'text/plain', buffer: Buffer.from('export const answer = 42;') })
  await page.getByRole('textbox', { name: 'Message repository' }).fill('Explain this file')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect.poll(() => sent).toContain('export const answer = 42;')
  expect(sent).toContain('Attached file: context.ts')
  await expect(page.getByRole('article', { name: 'AI response' }).last()).toContainText('attached file exports')
  await expect(page.locator('[data-slot="attachment"]')).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Message repository' })).toHaveValue('')
})

test('scroller opens at latest, preserves reading position and jumps back to the live edge', async ({ page }) => {
  const history = Array.from({ length: 35 }, (_, index): ChatMessage => ({
    ...initialMessages[index % 2], id: `message-${index}`, content: `Message ${index}\n\n${'Repository explanation and source details. '.repeat(12)}`,
  }))
  await setup(page, history)
  await open(page)
  const viewport = page.getByRole('region', { name: 'Chat transcript' })
  const atEnd = () => viewport.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight < 10)
  await expect.poll(atEnd).toBe(true)
  await viewport.focus()
  await viewport.press('Home')
  await viewport.evaluate(el => { el.scrollTop = 0 })
  await expect.poll(atEnd).toBe(false)
  const jump = page.getByRole('button', { name: 'Jump to latest message' })
  await expect(jump).toHaveAttribute('data-active', 'true')
  await expect(jump).toBeEnabled()
  await jump.click()
  await expect.poll(atEnd).toBe(true)
  await expect(jump).toHaveAttribute('data-active', 'false')
})

test('streamed replies follow the live edge and pause when the reader scrolls away', async ({ page }) => {
  const history = Array.from({ length: 18 }, (_, index): ChatMessage => ({
    ...initialMessages[index % 2], id: `old-${index}`, content: `Earlier message ${index}: ${'Source explanation. '.repeat(12)}`,
  }))
  await setup(page, history)
  let saved = history
  await page.route('**/api/chat/sessions/one', route => route.fulfill({ json: saved }))
  await page.addInitScript(() => {
    const originalFetch = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input)
      if (init?.method === 'POST' && url.endsWith('/one/messages')) {
        const body = new ReadableStream<Uint8Array>({ start(controller) {
          ;(window as Window & { pushChatFrame?: (frame: string, close?: boolean) => void }).pushChatFrame = (frame, close) => {
            controller.enqueue(new TextEncoder().encode(frame))
            if (close) controller.close()
          }
        } })
        return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } })
      }
      return originalFetch(input, init)
    }
  })
  const push = (frame: string, close = false) => page.evaluate(({ frame, close }) => {
    ;(window as Window & { pushChatFrame?: (frame: string, close?: boolean) => void }).pushChatFrame!(frame, close)
  }, { frame, close })
  await open(page)
  const viewport = page.getByRole('region', { name: 'Chat transcript' })
  const atEnd = () => viewport.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight < 12)
  await expect.poll(atEnd).toBe(true)
  await page.getByRole('textbox', { name: 'Message repository' }).fill('Explain a change')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'AI is responding' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => typeof (window as Window & { pushChatFrame?: unknown }).pushChatFrame)).toBe('function')
  try {
    const user: ChatMessage = { ...initialMessages[0], id: 'stream-user', content: 'Explain a change' }
    const firstChunk = 'A streamed explanation of the repository. '.repeat(140)
    await push(sse('user_message', user) + sse('token', firstChunk))
    await expect.poll(atEnd).toBe(true)
    await viewport.focus()
    await viewport.press('Home')
    await viewport.evaluate(el => { el.scrollTop = 0 })
    await expect.poll(atEnd).toBe(false)
    await push(sse('token', '\n\nTail marker: more context. '.repeat(30)))
    await expect(page.locator('[data-message-id="streaming-reply"]')).toContainText('Tail marker')
    await expect.poll(() => viewport.evaluate(el => el.scrollTop)).toBeLessThan(10)
    await page.getByRole('button', { name: 'Jump to latest message' }).click()
    await expect.poll(atEnd).toBe(true)
    await push(sse('token', '\n\nFinal token. '.repeat(30)))
    await expect.poll(atEnd).toBe(true)
    const assistant: ChatMessage = { ...initialMessages[1], id: 'stream-ai', content: `${firstChunk}\n\nStream complete.` }
    saved = [...history, user, assistant]
    await push(sse('assistant_message', assistant) + sse('done', null), true)
    await expect(page.getByRole('article', { name: 'AI response' }).last()).toContainText('Stream complete')
    await expect(page.getByRole('textbox', { name: 'Message repository' })).toBeEnabled()
  } finally {
    await page.evaluate(() => {
      try { (window as Window & { pushChatFrame?: (frame: string, close?: boolean) => void }).pushChatFrame?.('', true) } catch { /* stream already closed */ }
    })
  }
})

for (const width of [320, 768, 1440]) {
  test(`responsive chat and WCAG checks at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    if (width === 320) await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
    await setup(page)
    await open(page)
    await expect(page.getByRole('article', { name: 'AI response' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
    expect(results.violations).toEqual([])
    if (width === 320) {
      await page.getByRole('button', { name: 'Chat history', exact: true }).click()
      const drawerResults = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
      expect(drawerResults.violations).toEqual([])
      await page.keyboard.press('Escape')
    }
    await page.screenshot({ path: `test-results/chat-ui-${test.info().project.name}-${width}.png`, fullPage: true, animations: 'disabled' })
  })
}
