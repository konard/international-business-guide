/* global document, window, URL, localStorage */
import assert from 'node:assert/strict';
import { decode } from 'lino-objects-codec';
import { readdir } from 'node:fs/promises';
import { withBrowser } from './guide-browser.mjs';

// Route only the built files under a project Pages path. A remote request
// during normal use would leak visitor data and must fail this check.
async function exercise(browser) {
  const page = await browser.newPage({
    locale: 'es',
    permissions: [],
    serviceWorkers: 'block',
  });
  const errors = [];
  const root = 'https://guide.invalid/international-business-guide/';
  const paths = new Map(
    (await readdir('dist')).map((name) => [
      new URL(name, root).href,
      `dist/${name}`,
    ])
  );
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) => {
    const url = route.request().url();
    const path = paths.get(url);
    if (!path) {
      errors.push(url);
      return route.abort();
    }
    return route.fulfill({ path });
  });
  await page.goto(`${root}index.html`);
  const choose = (key, value) => page.selectOption(`#${key}`, value);
  const tab = (name) =>
    page.getByRole('navigation').getByText(name, { exact: true }).click();
  await page.waitForSelector('#sections .tab');
  assert.equal(await page.inputValue('#language'), 'es');
  assert.equal(await page.inputValue('#currency'), 'EUR');
  assert.equal(await page.inputValue('#passport'), '');
  assert.match(await page.innerText('.steps'), /Acuerda los administradores/);
  await choose('language', 'en');
  await choose('currency', 'GBP');
  await tab('Cost calculator');
  assert.match(
    await page.innerText('#panel'),
    /Companies House online incorporation only/
  );
  await tab('Business setup');
  await page.locator('.number').first().click();
  assert.match(await page.innerText('.badge'), /^1 /);
  await choose('passport', 'FR');
  assert.equal(await page.locator('#passport option[value=FX]').count(), 0);
  assert.match(await page.innerText('.steps'), /UK ETA/);
  await choose('passport', 'US');
  assert.match(await page.innerText('.badge'), /^0 /);
  assert.match(await page.innerText('.steps'), /UK ETA/);
  await choose('type', 'nonprofit');
  await page.getByText('Use a provider', { exact: true }).click();
  assert.match(await page.innerText('.steps'), /charity solicitor/);
  await choose('type', 'company');
  await tab('Providers');
  assert.equal(await page.locator('.offer').count(), 10);
  assert.equal(
    await page
      .locator('.offer')
      .getByText(/Address matched/)
      .count(),
    10
  );
  assert.doesNotMatch(
    (await page.locator('.offer').allInnerTexts()).join(' '),
    /Osome|Smart Formations/
  );
  assert.match(await page.innerText('#panel'), /Smart Formations/);
  assert.match(await page.innerText('#panel'), /Companies House · 09595646/);
  const first = page.locator('.offer').first();
  const packagePrice = await first.locator('strong').innerText();
  assert.match(await first.innerText(), /Filing included/);
  await first.locator('button').click();
  assert.equal(await page.locator('[name=filing]').count(), 0);
  assert.match(await page.innerText('#panel'), /Filing included/);
  assert.ok((await page.innerText('.amount')).includes(packagePrice));
  await page.fill('[name=outbound]', '150');
  await page.fill('[name=inbound]', '120');
  await page.fill('[name=days]', '3');
  await page.fill('[name=living]', '10');
  assert.match(await page.innerText('.amount'), /314\.99/);
  await page.fill('[name=days]', '-1');
  assert.match(await page.innerText('#summary'), /non-negative/);
  await page.fill('[name=days]', '3');
  await choose('currency', 'USD');
  assert.match(await page.innerText('#panel'), /Original amount/);
  await choose('currency', 'GBP');
  assert.match(await page.innerText('.amount'), /314\.99/);
  await mobile(page, choose, tab);
  assert.deepEqual(errors, []);
}

async function checkSchengen(page, choose, tab) {
  await choose('passport', 'ES');
  await choose('code', 'FR');
  await tab('Providers');
  assert.equal(await page.locator('.offer').count(), 10);
  assert.equal(await page.locator('.offer').getByText(/SIREN/).count(), 8);
  assert.equal(
    await page
      .locator('.offer')
      .getByText(/published by the firm/)
      .count(),
    2
  );
  await tab('Visas & citizenship');
  assert.match(await page.innerText('#panel'), /EU citizen/);
  assert.doesNotMatch(await page.innerText('#panel'), /90 days in any 180/);
  await choose('passport', 'BR');
  assert.match(await page.innerText('#panel'), /90 days in any 180/);
  assert.match(await page.innerText('#panel'), /Annex II lists/);
  await choose('passport', 'IN');
  assert.match(await page.innerText('#panel'), /Annex I lists/);
  assert.doesNotMatch(await page.innerText('#panel'), /Annex II lists/);
  await choose('passport', 'RS');
  assert.match(await page.innerText('#panel'), /biometric passport/);
  await choose('language', 'es');
  assert.match(await page.innerText('#panel'), /pasaporte biométrico/);
  await choose('language', 'en');
  await choose('passport', 'ES');
}

async function mobile(page, choose, tab) {
  await page.setViewportSize({ width: 360, height: 790 });
  await choose('code', 'HK');
  await tab('Providers');
  assert.doesNotMatch(
    (await page.locator('.offer').allInnerTexts()).join(' '),
    /Statrys/
  );
  assert.match(await page.innerText('#panel'), /Statrys/);
  await checkSchengen(page, choose, tab);
  await choose('code', 'AO');
  assert.match(await page.innerText('#panel'), /Constitutional provisions/);
  assert.doesNotMatch(await page.innerText('#panel'), /business travel for US/);
  await choose('passport', 'US');
  assert.match(await page.innerText('#panel'), /business travel for US/);
  await choose('passport', 'ES');
  await tab('Business setup');
  assert.match(await page.innerText('#panel'), /commercial operations permit/);
  assert.match(await page.innerText('#panel'), /published · 2024-02-01/);
  await choose('language', 'es');
  assert.match(await page.innerText('#panel'), /oficina de representación/);
  await choose('language', 'en');
  assert.match(await page.innerText('#panel'), /World Bank/);
  assert.match(
    await page.innerText('.steps'),
    /office issues the operating licence/
  );
  assert.match(await page.innerText('.steps'), /bank approvals/);
  assert.match(await page.innerText('#panel'), /Registry fees listed online/);
  assert.match(
    await page.innerText('#panel'),
    /Minimum local national staffing requirement/
  );
  assert.doesNotMatch(
    await page.innerText('#panel'),
    /Deadline for reporting beneficial owners/
  );
  await tab('Cost calculator');
  await page.getByText('Company setup time and costs · 2025 survey').click();
  assert.match(await page.innerText('#panel'), /11,000/);
  assert.equal(await page.inputValue('[name=filing]'), '');
  assert.match(await page.innerText('#summary'), /Subtotal/);
  await tab('Sources');
  assert.match(await page.innerText('#panel'), /Collected/);
  assert.equal(
    await page.locator('[download]').getAttribute('href'),
    './guide.lino'
  );
  assert.deepEqual(
    decode({
      notation: await page.evaluate(() => localStorage.getItem('atlas')),
    }),
    { code: 'AO', language: 'en', currency: 'GBP', passport: 'ES' }
  );
  await tab('Business setup');
  await choose('code', 'AT');
  await choose('forms', { label: 'Gesellschaft mit beschränkter Haftung' });
  await choose('authorities', { label: 'Commercial Register · Austria' });
  assert.match(
    await page.innerText('.steps'),
    /Gesellschaft mit beschränkter Haftung/
  );
  await tab('Cost calculator');
  assert.match(await page.innerText('#panel'), /Commercial Register/);
  assert.match(
    await page.innerText('#panel'),
    /Gesellschaft mit beschränkter Haftung/
  );
  await tab('Business setup');
  await choose('type', 'nonprofit');
  assert.equal(await page.inputValue('#forms'), '');
  assert.equal(await page.inputValue('#authorities'), '');
  assert.match(await page.innerText('.steps'), /dissolution clause/);
  await page.getByText('Use a provider', { exact: true }).click();
  assert.match(await page.innerText('.steps'), /handover deadline/);
  await choose('code', 'GS');
  await choose('language', 'es');
  assert.ok(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <= window.innerWidth &&
        [...document.querySelectorAll('nav button')].every(
          (el) => el.getBoundingClientRect().right <= window.innerWidth
        )
    )
  );
  await page.reload();
  await page.waitForSelector('#sections .tab');
  assert.equal(await page.inputValue('#code'), 'GS');
  assert.equal(await page.inputValue('#passport'), 'ES');
  assert.equal(await page.inputValue('#currency'), 'GBP');
}

await withBrowser(exercise);
console.log('Guide browser checks passed.');
