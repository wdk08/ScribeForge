import { expect, test } from '@playwright/test';
import { newManuscript } from '../../../js/scribeforge/model.js';

const editor = page => page.getByRole('textbox', { name: 'Manuscript editor' });
const notification = page => page.locator('#scribeforge-update');

async function openDesktop(page) {
  const manuscript = newManuscript('Updater fixture', undefined, 'Original paragraph.');
  await page.addInitScript(record => {
    localStorage.setItem('scribeforge.autosave', 'false');
    const listeners = new Map();
    const fixture = window.updateFixture = { calls: [], saveFails: false, downloadFails: false, respond: null, current: record.current };
    fixture.check = () => listeners.get('scribeforge-help')?.({ payload: 'check' });
    window.__TAURI__ = {
      event: { async listen(name, callback) { listeners.set(name, callback); return () => listeners.delete(name); } },
      core: { async invoke(command, args) {
        switch (command) {
          case 'associated_manuscripts': return [];
          case 'desktop_app_info': return { version: '1.0.2', platform: 'macos', updatesConfigured: true };
          case 'desktop_update_check':
            fixture.calls.push('check');
            return new Promise(resolve => { fixture.respond = resolve; });
          case 'desktop_update_download':
            fixture.calls.push('download');
            if (fixture.downloadFails) throw new Error('Fixture signature mismatch');
            listeners.get('scribeforge-update-progress')?.({ payload: { downloaded: 50, total: 100 } });
            return new Promise(resolve => { fixture.respond = resolve; });
          case 'desktop_update_install': fixture.calls.push('install'); return;
          case 'desktop_update_restart': fixture.calls.push('restart'); return;
          case 'manuscripts':
            if (args.action === 'get') return record;
            if (args.action === 'put') {
              fixture.calls.push('save');
              if (fixture.saveFails) throw new Error('Fixture disk unavailable');
              fixture.current = args.body.current; return 2;
            }
        }
        throw new Error(`Unexpected command ${command}`);
      } },
    };
  }, { id: manuscript.documentId, current: manuscript, revision: 1 });
  await page.goto(`/editor.html?id=${manuscript.documentId}`);
  await expect(editor(page)).toBeEditable();
  await page.waitForFunction(() => document.querySelector('#about-scribeforge'));
  await expect(page.locator('#about-scribeforge .sf-about-version')).toHaveText('Version 1.0.2');
}

test('the shared updater defers installation and the About interface retains ScribeForge identity', async ({ page }) => {
  await openDesktop(page);
  await editor(page).fill('Writing while the update check runs.');
  await page.evaluate(() => { void window.updateFixture.check(); });
  await page.waitForFunction(() => window.updateFixture.respond !== null);
  await page.evaluate(() => window.updateFixture.respond({ update: { version: '2.0.0', notes: 'New prose features', phase: 'available' } }));
  await expect(notification(page)).toBeVisible();
  await expect(notification(page)).toContainText('New prose features');
  await notification(page).getByRole('button', { name: 'Later', exact: true }).click();
  await expect(notification(page)).not.toBeVisible();
  expect(await page.evaluate(() => window.updateFixture.calls)).toEqual(['check']);
  await expect(editor(page)).toHaveText('Writing while the update check runs.');
  await expect(page.locator('#about-scribeforge')).toContainText('ScribeForge');
});

test('Update Now reports progress and errors and prevents installation when manuscript saving fails', async ({ page }) => {
  await openDesktop(page);
  await editor(page).fill('Save this before restarting.');
  await page.evaluate(() => { void window.updateFixture.check(); });
  await page.waitForFunction(() => window.updateFixture.respond !== null);
  await page.evaluate(() => {
    window.updateFixture.downloadFails = true;
    window.updateFixture.respond({ update: { version: '2.0.0', phase: 'available' } });
  });
  const update = notification(page);
  await update.getByRole('button', { name: 'Update Now' }).click();
  await expect(update.locator('[data-error]')).toContainText('Fixture signature mismatch');
  await page.evaluate(() => Object.assign(window.updateFixture, { downloadFails: false, saveFails: true }));
  await update.getByRole('button', { name: 'Update Now' }).click();
  await expect(update.getByRole('status')).toHaveText('50% downloaded');
  await page.evaluate(() => window.updateFixture.respond());
  await expect(update.locator('[data-error]')).toContainText('Fixture disk unavailable');
  expect(await page.evaluate(() => window.updateFixture.calls)).toEqual(['check', 'download', 'download', 'save']);
  await page.evaluate(() => { window.updateFixture.saveFails = false; });
  await update.getByRole('button', { name: 'Install Update' }).click();
  await expect.poll(() => page.evaluate(() => window.updateFixture.calls.slice(-2))).toEqual(['save', 'install']);
  expect(await page.evaluate(() => window.updateFixture.current.content.content[0].content[0].text)).toBe('Save this before restarting.');
  await update.getByRole('button', { name: 'Restart Now' }).click();
  await expect.poll(() => page.evaluate(() => window.updateFixture.calls.at(-1))).toBe('restart');
});

test('browser mode has no desktop updater', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'YOUR STORIES' })).toBeVisible();
  await expect(page.locator('#scribeforge-update')).toHaveCount(0);
});
