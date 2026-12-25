import type { Page } from '@playwright/test';
import { request } from '@playwright/test';
import { test, expect } from '../fixtures/test';

/**
 * Pick tomorrow evening on the first screen of the guest page and go on to
 * "who is coming". Party size, days and free times are all on that screen.
 */
async function advanceToContactStep(page: Page, tenantId: string) {
  await page.goto(`reserve/${tenantId}`);
  await page.locator('button', { hasText: /Tomorrow|Yarın/ }).click();
  await page.locator('button:enabled', { hasText: /^(1[7-9]|2[0-3]):\d{2}$/ }).first().click();
  await page.getByRole('button', { name: /^Continue$|^Devam/i }).click();
}

const SUBMIT = /Book the table|Rezervasyonu tamamla|Send booking request|Rezervasyon isteği gönder/i;

async function submitBooking(page: Page, tenantId: string): Promise<string> {
  const posted = page.waitForResponse(
    (r) => r.url().includes(`/public/reservations/${tenantId}`) && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: SUBMIT }).click();
  expect((await posted).status()).toBe(201);
  const number = page.getByText(/R-\d{8}-\d+/i).first();
  await expect(number).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('body')).not.toContainText('Invalid Date');
  return (await number.textContent())!.trim();
}

test.describe('Reservations — public booking + admin view', () => {
  test('public reservation page loads for demo tenant', async ({ page, demoTenantId }) => {
    await page.goto(`reserve/${demoTenantId}`);
    await expect(page).toHaveURL(new RegExp(`/reserve/${demoTenantId}`));
    await expect(page.locator('body')).toContainText(/reservation|rezervasyon/i, {
      timeout: 15_000,
    });
  });

  test('reservation lookup page is reachable and uses the redesigned shell', async ({
    page,
    demoTenantId,
  }) => {
    await page.goto(`reserve/${demoTenantId}/lookup`);
    await expect(page).toHaveURL(/lookup/);
    await expect(page.locator('body')).not.toContainText('Invalid Date');
  });

  test('admin reservations page renders', async ({ adminPage }) => {
    await adminPage.goto('admin/reservations');
    await expect(adminPage).toHaveURL(/\/admin\/reservations/);
  });

  test('backend rejects past-time bookings (defense regardless of minAdvanceBooking)', async ({
    demoTenantId,
  }) => {
    // Hit the public-create endpoint directly with a time strictly in
    // the past on today's date. Regression guard for the bug where
    // `if (settings.minAdvanceBooking)` short-circuited the past-time
    // check for any tenant whose setting was 0 / undefined.
    const ctx = await request.newContext({ baseURL: 'http://localhost:50080/api/' });
    const todayISO = new Date().toISOString().slice(0, 10);
    // Pick a deterministically-past time: 00:01 — always in the past
    // by the time tests run (the demo opens at 00:00 but past-time
    // check uses `< now`, so 00:01 today < now late-afternoon test).
    const res = await ctx.post(`public/reservations/${demoTenantId}`, {
      data: {
        date: todayISO,
        startTime: '00:01',
        endTime: '01:01',
        guestCount: 2,
        customerName: 'E2E past-time probe',
        customerEmail: `past-${Date.now()}@example.com`,
      },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/past|too soon/i);
    await ctx.dispose();
  });

  test('contact step asks for a phone or an email', async ({ page, demoTenantId }) => {
    await advanceToContactStep(page, demoTenantId);
    await page.locator('input[autocomplete="name"]').fill('E2E Tester');
    await page.getByRole('button', { name: SUBMIT }).click();
    await expect(page.locator('[id$="-error"]').first()).toBeVisible();
    await expect(page.getByText(/R-\d{8}-\d+/i)).toHaveCount(0);
  });

  test('email-only booking can be opened again and cancelled by the guest', async ({
    page,
    demoTenantId,
  }) => {
    await advanceToContactStep(page, demoTenantId);
    // Unique email per run: same email + date + time is refused as a duplicate.
    const uniq = Date.now();
    await page.locator('input[autocomplete="name"]').fill(`E2E Email Only ${uniq}`);
    await page.locator('input[type="email"]').fill(`e2e-email-only-${uniq}@example.com`);
    const number = await submitBooking(page, demoTenantId);

    // This browser remembers the booking, so it opens without typing anything.
    await page.goto(`reserve/${demoTenantId}/lookup`);
    await expect(page.getByText(number)).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /^Cancel|iptal et/i }).first().click();
    const cancelled = page.waitForResponse((r) => r.url().endsWith('/cancel'));
    await page.getByRole('dialog').getByRole('button', { name: /cancel|iptal et/i }).first().click();
    expect((await cancelled).status()).toBe(200);
  });

  test('phone-only booking → lookup-by-phone retrieves the reservation', async ({
    page,
    demoTenantId,
  }) => {
    await advanceToContactStep(page, demoTenantId);
    const phone = `53${Date.now().toString().slice(-8)}`;
    await page.locator('input[autocomplete="name"]').fill(`E2E Phone Only ${Date.now()}`);
    await page.locator('input[type="tel"]').fill(phone);
    const number = await submitBooking(page, demoTenantId);

    // As if on another phone: nothing is remembered.
    await page.evaluate(() => localStorage.clear());
    await page.goto(`reserve/${demoTenantId}/lookup`);
    await page.locator('#lookup-number').fill(number);
    await page.locator('#lookup-contact').fill(phone);
    await page.locator('form button[type="submit"]').click();
    await expect(page.getByText(number)).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('body')).not.toContainText('Invalid Date');
  });
});
