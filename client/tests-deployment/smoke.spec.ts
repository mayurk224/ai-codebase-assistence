import { expect, test } from '@playwright/test';

test('production login renders with working API and static assets', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/login');
  await expect(page.getByRole('button', { name: 'Login with GitHub' })).toBeVisible();
  await expect(page.getByText('Unable to check your session')).toHaveCount(0);
  expect((await page.request.get('/api/auth/me')).status()).toBe(401);
  expect((await page.request.get('/healthz')).status()).toBe(200);
  expect(errors).toEqual([]);
});

test('unauthenticated deep links return to login', async ({ page }) => {
  await page.goto('/dashboard/repositories');
  await expect(page).toHaveURL(/\/login\?next=/);
  await expect(page.getByRole('button', { name: 'Login with GitHub' })).toBeVisible();
});
