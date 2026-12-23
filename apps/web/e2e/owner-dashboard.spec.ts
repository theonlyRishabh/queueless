import { expect, test, type Page } from '@playwright/test';

async function signInAsOwner(page: Page) {
  await page.goto('/login');
  await page.locator('#login-email').fill('owner@citycare.dev');
  await page.locator('#login-password').fill('DemoPass!234');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL('**/dashboard', { timeout: 20_000 });
}

test.describe('Owner dashboard', () => {
  test('owner signs in and runs the live queue console with a walk-in token', async ({ page }) => {
    await signInAsOwner(page);
    await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening)/ })).toBeVisible();

    await page.getByRole('link', { name: 'Queues', exact: true }).click();
    await page.waitForURL('**/dashboard/queues');
    await expect(page.getByRole('heading', { name: 'Queues', exact: true })).toBeVisible();

    await page.getByRole('link', { name: 'Open console' }).first().click();
    await page.waitForURL('**/dashboard/queue/**');
    await expect(page.getByRole('button', { name: 'Call next' })).toBeVisible();

    const customerName = `E2E Guest ${Date.now()}`;
    await page.getByRole('button', { name: 'Walk-in', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Add walk-in customer' })).toBeVisible();
    await page.locator('#wi-name').fill(customerName);
    await page.getByRole('button', { name: 'Create token' }).click();

    await expect(page.getByText(/created for E2E Guest/)).toBeVisible({ timeout: 15_000 });
    const row = page.locator('li', { hasText: customerName }).first();
    await expect(row).toBeVisible();

    await row.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.getByText(/Token .*cancel done/)).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('li', { hasText: customerName })).toHaveCount(0);
  });

  test('notifications, billing, support and settings pages render', async ({ page }) => {
    await signInAsOwner(page);

    await page.goto('/dashboard/notifications');
    await expect(page.getByRole('heading', { name: 'Notifications', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Mark all read' })).toBeVisible();
    await page.getByRole('button', { name: 'Delivery log' }).click();
    await expect(page.getByRole('columnheader', { name: 'Channel' }).or(page.getByText('No deliveries yet'))).toBeVisible();

    await page.goto('/dashboard/billing');
    await expect(page.getByRole('heading', { name: 'Billing & plan', exact: true })).toBeVisible();
    await expect(page.getByText('Current plan', { exact: true })).toBeVisible();
    await expect(page.getByText('Starter', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Professional', { exact: true }).first()).toBeVisible();

    await page.goto('/dashboard/support');
    await expect(page.getByRole('heading', { name: 'Help & support', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'New ticket' }).click();
    await expect(page.getByRole('heading', { name: 'Open a support ticket' })).toBeVisible();
    await page.keyboard.press('Escape');

    await page.goto('/dashboard/settings');
    await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
    await page.getByRole('main').getByRole('button', { name: 'Notifications', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Delivery channels' })).toBeVisible();
    await page.getByRole('button', { name: 'My account', exact: true }).click();
    await expect(page.getByText(/password/i).first()).toBeVisible();
  });

  test('every dashboard section loads without client errors', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await signInAsOwner(page);
    const sections: Array<{ path: string; heading: string | RegExp }> = [
      { path: '/dashboard', heading: /Good (morning|afternoon|evening)/ },
      { path: '/dashboard/queues', heading: 'Queues' },
      { path: '/dashboard/appointments', heading: 'Appointments' },
      { path: '/dashboard/customers', heading: 'Customers' },
      { path: '/dashboard/analytics', heading: 'Analytics' },
      { path: '/dashboard/branches', heading: 'Branches' },
      { path: '/dashboard/services', heading: 'Services' },
      { path: '/dashboard/counters', heading: 'Counters' },
      { path: '/dashboard/staff', heading: 'Staff' },
      { path: '/dashboard/displays', heading: 'TV Displays' },
      { path: '/dashboard/notifications', heading: 'Notifications' },
      { path: '/dashboard/billing', heading: 'Billing & plan' },
      { path: '/dashboard/support', heading: 'Help & support' },
      { path: '/dashboard/settings', heading: 'Settings' },
    ];

    for (const s of sections) {
      await page.goto(s.path);
      await expect(page.getByRole('heading', { name: s.heading, exact: typeof s.heading === 'string' }).first()).toBeVisible();
      await expect(page.getByRole('heading', { name: "This page couldn't load" })).toHaveCount(0);
    }
    expect(pageErrors).toEqual([]);
  });

  test('non-admin users cannot open the super admin console', async ({ page }) => {
    await signInAsOwner(page);
    await page.goto('/super-admin');
    await expect(page.getByRole('heading', { name: 'Platform access required' })).toBeVisible();
  });
});
