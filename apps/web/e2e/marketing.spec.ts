import { expect, test } from '@playwright/test';

test.describe('Marketing site', () => {
  test('landing page renders and shows the creator links', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();

    const footer = page.locator('footer');
    await expect(footer.getByRole('link', { name: "Open Rishabh's GitHub profile" }).first()).toHaveAttribute('href', 'https://github.com/theonlyRishabh');
    await expect(footer.getByRole('link', { name: 'Email Rishabh' }).first()).toHaveAttribute('href', 'mailto:rishabhgg2004@gmail.com');
    await expect(footer.getByRole('link', { name: "Open Rishabh's portfolio website" }).first()).toHaveAttribute('href', 'https://rish4bh.is-a.dev');
    await expect(footer.getByText(/Built by Rishabh/)).toBeVisible();
  });

  test('pricing lists every plan', async ({ page }) => {
    await page.goto('/pricing');
    await expect(page.getByRole('heading', { name: 'Simple pricing that grows with your queue' })).toBeVisible();
    for (const name of ['Free', 'Starter', 'Professional', 'Enterprise']) {
      await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
    }
    await expect(page.getByText('Most popular')).toBeVisible();
  });

  test('contact form submits successfully', async ({ page }) => {
    await page.goto('/contact');
    await page.locator('#c-name').fill('E2E Tester');
    await page.locator('#c-email').fill('e2e@example.com');
    await page.locator('#c-subject').fill('Playwright smoke test');
    await page.locator('#c-message').fill('This message was sent by the automated Playwright smoke test to verify the contact form.');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByText(/Thanks for reaching out, E2E/)).toBeVisible({ timeout: 20_000 });
  });
});
