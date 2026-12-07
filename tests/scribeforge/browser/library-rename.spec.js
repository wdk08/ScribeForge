import { test, expect } from '@playwright/test';
import { newManuscript } from '../../../js/scribeforge/model.js';
test('the unified library renames an existing manuscript without changing its content or ID', async ({ page }) => {
  const manuscript = newManuscript('Original title', undefined, 'Keep this manuscript 雪.');
  await page.goto('/');
  await page.locator('#import-picker').setInputFiles({ name: 'Original.stf', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(manuscript)) });
  await expect(page.getByRole('textbox', { name: 'Manuscript editor' })).toBeEditable();
  await page.getByRole('link', { name: 'Home' }).click();
  await page.getByLabel('Options for Original title').click();
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Rename manuscript' });
  await modal.getByLabel('Manuscript title').fill('Renamed manuscript');
  await modal.getByRole('button', { name: 'Rename', exact: true }).click();
  await page.getByRole('button', { name: 'Renamed manuscript', exact: true }).click();
  expect(new URL(page.url()).searchParams.get('id')).toBe(manuscript.documentId);
  await expect(page.getByRole('textbox', { name: 'Manuscript editor' })).toHaveText('Keep this manuscript 雪.');
});
