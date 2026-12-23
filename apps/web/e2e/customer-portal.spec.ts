import { expect, test } from '@playwright/test';

test.describe('Customer portal and TV display', () => {
  test('customer joins a queue, tracks the token, cancels it and sees it in history', async ({ page }) => {
    await page.goto('/join/citycare-sonipat');
    await expect(page.getByText('City Care Clinic').first()).toBeVisible();
    await page.getByRole('link', { name: 'Join queue' }).first().click();
    await page.waitForURL('**/q/**');

    await page.locator('#join-name').fill('E2E Customer');
    await page.locator('#join-phone').fill('+919876501234');
    await page.locator('input[type="checkbox"][required]').check();
    await page.getByRole('button', { name: 'Get my token' }).click();

    await page.waitForURL('**/ticket/**', { timeout: 20_000 });
    await expect(page.getByRole('heading', { name: 'You are in the queue' })).toBeVisible();
    const tokenLocator = page.getByText(/^[A-Z]{1,2}\d{2,}$/).first();
    await expect(tokenLocator).toBeVisible();
    const tokenNumber = (await tokenLocator.textContent())?.trim() ?? '';
    expect(tokenNumber.length).toBeGreaterThan(0);

    await page.getByRole('button', { name: 'Cancel my token' }).click();
    await page.getByRole('button', { name: 'Yes, cancel it' }).click();
    await expect(page.getByRole('heading', { name: 'Token cancelled' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Cancel my token' })).toHaveCount(0);

    await page.goto('/my-tickets');
    await expect(page.getByRole('heading', { name: 'My tickets' })).toBeVisible();
    await expect(page.getByText(tokenNumber).first()).toBeVisible();

    await page.goto('/display/citycare-sonipat-display');
    await expect(page.getByText('Now serving', { exact: false }).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('City Care Clinic').first()).toBeVisible();

    await page.goto('/help');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  });
});
