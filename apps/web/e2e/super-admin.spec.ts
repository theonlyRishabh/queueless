import { expect, test, type Page } from '@playwright/test';

async function signInAsAdmin(page: Page) {
  await page.goto('/login?next=/super-admin');
  await page.locator('#login-email').fill('admin@queueless.app');
  await page.locator('#login-password').fill('SuperAdmin!234');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL('**/super-admin', { timeout: 20_000 });
}

test.describe('Super admin console', () => {
  test('platform admin signs in and browses every console section', async ({ page }) => {
    await signInAsAdmin(page);
    await expect(page.getByRole('heading', { name: 'Platform overview', exact: true })).toBeVisible();
    await expect(page.getByText('Monthly recurring revenue')).toBeVisible();

    const sections: Array<{ link: string; heading: string; url: string }> = [
      { link: 'Organizations', heading: 'Organizations', url: '/super-admin/organizations' },
      { link: 'Users', heading: 'Users', url: '/super-admin/users' },
      { link: 'Plans', heading: 'Plans', url: '/super-admin/plans' },
      { link: 'Subscriptions', heading: 'Subscriptions', url: '/super-admin/subscriptions' },
      { link: 'Payments', heading: 'Payments', url: '/super-admin/payments' },
      { link: 'Support tickets', heading: 'Support tickets', url: '/super-admin/support' },
      { link: 'Audit logs', heading: 'Audit logs', url: '/super-admin/audit-logs' },
      { link: 'Admins', heading: 'Platform admins', url: '/super-admin/admins' },
      { link: 'Settings', heading: 'Platform settings', url: '/super-admin/settings' },
    ];

    for (const s of sections) {
      await page.getByRole('link', { name: s.link, exact: true }).click();
      await page.waitForURL(`**${s.url}`);
      await expect(page.getByRole('heading', { name: s.heading, exact: true })).toBeVisible();
    }

    await page.getByRole('link', { name: 'Organizations', exact: true }).click();
    const orgRow = page.locator('tr', { hasText: 'City Care Clinic' }).first();
    await expect(orgRow).toBeVisible();
    await orgRow.getByRole('button', { name: 'Manage' }).click();
    await expect(page.getByRole('dialog').getByRole('heading', { name: 'City Care Clinic' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('demo quick sign-in buttons work from the login page', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: 'Super admin' }).click();
    await page.waitForURL('**/super-admin', { timeout: 20_000 });
    await expect(page.getByRole('heading', { name: 'Platform overview', exact: true })).toBeVisible();
  });
});
