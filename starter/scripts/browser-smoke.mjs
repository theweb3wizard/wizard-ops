import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { strict as assert } from 'node:assert';
const port = Number(process.env.DEMO_PORT || 18877);
const root = 'http://127.0.0.1:' + port;
const artifactDir = resolve(process.env.BROWSER_ARTIFACT_DIR || 'test-results');
await mkdir(artifactDir, { recursive: true });
const server = spawn(process.execPath, ['scripts/demo.mjs'], {
  env: { ...process.env, DEMO_PORT: String(port) },
  stdio: 'inherit',
});
let browser;
try {
  for (let attempt = 0; attempt < 50; attempt++) {
    try {
      if ((await fetch(root + '/health')).ok) break;
    } catch {
      /* wait */
    }
    await new Promise((r) => setTimeout(r, 100));
    if (attempt === 49) throw new Error('Local demo did not start');
  }
  browser = await chromium.launch({
    ...(process.env.PLAYWRIGHT_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE } : {}),
    headless: true,
    args: process.env.PLAYWRIGHT_NO_SANDBOX === '1' ? ['--no-sandbox', '--disable-dev-shm-usage'] : [],
  });
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const issues = [];
  p.setDefaultTimeout(10000);
  p.on('pageerror', (e) => issues.push(String(e)));
  async function signIn(page, token) {
    await page.goto(root);
    await page.getByLabel('Development token', { exact: true }).fill(token);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('link', { name: /Official answer registry/ }).click();
  }
  try {
    await signIn(p, 'dev-demo-owner-demo');
    await p.getByRole('heading', { name: 'Official answer registry' }).waitFor();
    await p.getByText(/R1 current/).waitFor();
    console.log('Registry loaded');
    await p.getByLabel('Support question').fill('Where are the migration instructions?');
    await p.getByRole('button', { name: 'Resolve against registry' }).click();
    await p.getByText(/Ready for human review/).waitFor();
    assert.match(await p.locator('.assurance-result').innerText(), /Official source:/);
    await p.screenshot({ path: resolve(artifactDir, 'wizard-ops-desktop.png'), fullPage: true });
    await p.getByLabel('Support question').fill('What is the bridge status?');
    await p.getByRole('button', { name: 'Resolve against registry' }).click();
    await p.getByText(/Hold — no answer/).waitFor();
    await p.getByRole('button', { name: 'New revision' }).click();
    await p.getByLabel('Topic key').fill('test-release');
    await p.getByLabel('Revision', { exact: true }).fill('1');
    await p.getByLabel('Internal title').fill('Synthetic launch FAQ');
    await p.getByLabel('Matching phrases').fill('launch faq');
    await p.getByLabel('Approved answer').fill('Read the official guide.');
    await p.getByLabel('Official source URL').fill('http://example.com/unsafe');
    await p.getByRole('button', { name: 'Save draft revision' }).click();
    await p.getByText('invalid_source', { exact: true }).waitFor();
    await p.getByLabel('Official source URL').fill('https://example.com/synthetic-launch');
    await p.getByRole('button', { name: 'Save draft revision' }).click();
    await p
      .getByText('Draft saved. An owner or admin must verify the source and approve it.', { exact: true })
      .waitFor();
    const card = p.locator('.assurance-entry').filter({ hasText: 'Synthetic launch FAQ' });
    await card.getByRole('button', { name: 'Review and approve' }).click();
    await p.getByRole('button', { name: 'Confirm source and approve' }).click();
    await p.getByText('Revision approved.', { exact: false }).first().waitFor();
    await p.getByLabel('Support question').fill('launch FAQ');
    await p.getByRole('button', { name: 'Resolve against registry' }).click();
    await p.getByText(/Ready for human review/).waitFor();
    await card.getByRole('button', { name: 'Archive revision' }).click();
    await p.getByRole('button', { name: 'Archive now' }).click();
    await p.getByText('Revision archived.', { exact: false }).first().waitFor();
    await p.getByLabel('Support question').fill('launch FAQ');
    await p.getByRole('button', { name: 'Resolve against registry' }).click();
    await p.getByText(/Hold — no answer/).waitFor();
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const mobile = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 1,
    });
    await mobile.goto(root);
    await mobile.getByLabel('Development token', { exact: true }).fill('dev-demo-owner-demo');
    await mobile.getByRole('button', { name: 'Sign in', exact: true }).click();
    await mobile.getByRole('button', { name: 'Menu', exact: true }).click();
    await mobile.getByRole('link', { name: /Official answer registry/ }).click();
    await mobile.getByRole('heading', { name: 'Official answer registry' }).waitFor();
    await mobile.getByText(/R1 current/).waitFor();
    assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await mobile.getByRole('button', { name: 'Menu', exact: true }).click();
    await mobile.getByRole('link', { name: 'Home', exact: true }).focus();
    await mobile.keyboard.press('Escape');
    assert.equal(
      await mobile.getByRole('button', { name: 'Menu', exact: true }).getAttribute('aria-expanded'),
      'false'
    );
    await mobile.getByRole('button', { name: 'Menu', exact: true }).click();
    await mobile.getByRole('link', { name: 'Home', exact: true }).click();
    await mobile.getByRole('heading', { name: 'Home', exact: true }).waitFor();
    assert.equal(
      await mobile.getByRole('button', { name: 'Menu', exact: true }).getAttribute('aria-expanded'),
      'false'
    );
    assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await mobile.getByRole('button', { name: 'Menu', exact: true }).click();
    await mobile.getByRole('link', { name: /Official answer registry/ }).click();
    await mobile.getByText(/R1 current/).waitFor();

    await mobile.screenshot({ path: resolve(artifactDir, 'wizard-ops-mobile.png'), fullPage: true });
    await p.screenshot({ path: resolve(artifactDir, 'wizard-ops-hold.png'), fullPage: false });
    await p.goto(root + '/#/home');
    await p.getByRole('heading', { name: 'Home', exact: true }).waitFor();
    await p.getByRole('heading', { name: 'Needs your attention' }).waitFor();
    await p.screenshot({ path: resolve(artifactDir, 'wizard-ops-overview.png'), fullPage: false });
    const landing = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await landing.goto(new URL('../../docs/site/index.html', import.meta.url).href);
    await landing.getByRole('heading', { name: /Official answers/ }).waitFor();
    await landing.screenshot({ path: resolve(artifactDir, 'wizard-ops-landing.png'), fullPage: false });
    await landing.setViewportSize({ width: 390, height: 844 });
    assert.equal(await landing.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await landing.screenshot({
      path: resolve(artifactDir, 'wizard-ops-landing-mobile.png'),
      fullPage: false,
    });
    const empty = await browser.newPage({ viewport: { width: 1024, height: 768 } });
    await signIn(empty, 'dev-other-viewer-joe');
    await empty.getByText('No official revisions yet', { exact: true }).waitFor();
    assert.equal(await empty.getByRole('button', { name: 'New revision' }).count(), 0);
    assert.equal(issues.length, 0, issues.join('; '));
    console.log(
      'PASS desktop/mobile: sign in, exact preview, expired hold, malformed source error, create draft, approve, preview, archive, hold, no horizontal overflow, isolated viewer empty state, no page errors'
    );
  } finally {
    await browser.close();
  }
} finally {
  server.kill();
}
