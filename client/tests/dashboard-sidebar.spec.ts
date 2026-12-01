import { expect, test, type Page } from '@playwright/test'
import { isDashboardNavActive } from '../lib/dashboard-nav'

const items = ['Overview', 'Repositories', 'Settings']
const paths = ['/dashboard/overview', '/dashboard/repositories', '/dashboard/settings']

test.beforeEach(async ({ page }) => {
  await page.context().addCookies([
    { name: 'acs_auth_cookie', value: '1', url: 'http://localhost:3000' },
  ])
  await page.route('**/api/auth/me', route => route.fulfill({ json: {
    id: '1', githubId: 123, githubUsername: 'octocat', displayName: 'Dashboard User', avatarUrl: null,
  } }))
  await page.route('**/api/repos?*', route => route.fulfill({ json: [] }))
})

async function navigation(page: Page, width: number) {
  if (width < 768) await page.getByRole('main').getByRole('button', { name: 'Toggle Sidebar', exact: true }).click()
  const nav = page.getByRole('navigation', { name: 'Dashboard navigation' })
  await expect(nav).toBeVisible()
  await expect(nav.getByRole('link')).toHaveText(items)
  // Includes the entire sidebar, so leftover project/submenu links cannot slip through.
  await expect(page.locator('[data-slot="sidebar"] a')).toHaveCount(3)
  return nav
}

test('active matching includes descendants without matching sibling prefixes', () => {
  expect(isDashboardNavActive('/dashboard', paths[1])).toBe(true)
  expect(isDashboardNavActive('/dashboard/repositories/repo-1', paths[1])).toBe(true)
  expect(isDashboardNavActive('/dashboard/repositories-other', paths[1])).toBe(false)
  expect(isDashboardNavActive('/dashboard/settings/profile', paths[2], true)).toBe(false)
})

for (const width of [320, 390, 767, 768, 1024, 1440]) {
  test(`exactly three working sidebar links at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 })
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto('/dashboard')
    for (let index = 0; index < items.length; index++) {
      const nav = await navigation(page, width)
      const link = nav.getByRole('link', { name: items[index], exact: true })
      await expect(link).toHaveAttribute('href', paths[index])
      await expect(link.locator('svg')).toHaveCount(1)
      await link.click()
      await expect(page).toHaveURL(paths[index])
      await expect(page.getByRole('heading', { name: items[index], exact: true, level: 1 })).toBeVisible()
      if (width < 768) await expect(page.getByRole('dialog', { name: 'Sidebar', exact: true })).toBeHidden()
      const updatedNav = await navigation(page, width)
      await expect(updatedNav.locator('[aria-current="page"]')).toHaveCount(1)
      await expect(updatedNav.getByRole('link', { name: items[index], exact: true })).toHaveAttribute('data-active', '')
      if (index === 1) await page.screenshot({ path: testInfo.outputPath('sidebar.png') })
      if (width < 768) await page.keyboard.press('Escape')
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    }
    await page.reload()
    const nav = await navigation(page, width)
    await expect(nav.getByRole('link', { name: 'Settings', exact: true })).toHaveAttribute('aria-current', 'page')
    if (width < 768) await page.keyboard.press('Escape')
    await page.goBack()
    await expect(page).toHaveURL(paths[1])
    const previousNav = await navigation(page, width)
    await expect(previousNav.getByRole('link', { name: 'Repositories', exact: true })).toHaveAttribute('aria-current', 'page')
    expect(errors).toEqual([])
  })
}

test('collapsed sidebar preserves tooltips, keyboard navigation and state between pages', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/dashboard')
  await page.getByRole('main').getByRole('button', { name: 'Toggle Sidebar', exact: true }).click()
  await expect(page.locator('[data-slot="sidebar"][data-state="collapsed"]')).toBeVisible()
  const nav = await navigation(page, 1440)
  const overview = nav.getByRole('link', { name: 'Overview', exact: true })
  await overview.hover()
  const tooltip = page.locator('[data-slot="tooltip-content"]')
  await expect(tooltip).toBeVisible()
  await expect(tooltip).toHaveText('Overview')
  await overview.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(paths[0])
  await expect(page.locator('[data-slot="sidebar"][data-state="collapsed"]')).toBeVisible()
  await expect(overview).toHaveAttribute('aria-current', 'page')
})

for (const theme of ['light', 'dark']) {
  test(`hover, active and focus use the sidebar design tokens in ${theme} mode`, async ({ page }) => {
    await page.addInitScript(value => localStorage.setItem('theme', value), theme)
    await page.goto('/dashboard')
    await expect(page.locator('html')).toHaveClass(new RegExp(theme))
    const nav = await navigation(page, 1440)
    const overview = nav.getByRole('link', { name: 'Overview', exact: true })
    const repositories = nav.getByRole('link', { name: 'Repositories', exact: true })
    const background = () => overview.evaluate(el => getComputedStyle(el).backgroundColor)
    const normalBackground = await background()
    await overview.hover()
    await expect.poll(background).not.toBe(normalBackground)
    expect(await background()).toBe(await repositories.evaluate(el => getComputedStyle(el).backgroundColor))
    await overview.focus()
    await page.keyboard.press('Tab')
    await expect(repositories).toBeFocused()
    expect(await repositories.evaluate(el => getComputedStyle(el).boxShadow)).not.toBe('none')
  })
}
