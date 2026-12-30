/* global document */
// Look up the UK firms by contracting name. Verify the number against the
// firm's own terms and the registered office manually before linking it.
import { readFile } from 'node:fs/promises';
import { parseLinks, visit, withBrowser } from '../scripts/guide-browser.mjs';

const offers = async (name) =>
  JSON.parse(await readFile(`site/data/${name}.json`, 'utf8'));
const providers = [
  ...(await offers('providers')),
  ...(await offers('unverified')),
];
const names = new Set(
  providers
    .filter(
      (item) =>
        item.code === 'GB' && (item.registry || item.address?.endsWith(', UK'))
    )
    .map((item) => item.legalName)
);

await withBrowser(async (browser) => {
  for (const name of names) {
    const url = `https://find-and-update.company-information.service.gov.uk/search/companies?q=${encodeURIComponent(
      name
    )}`;
    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const rows = await visit(
        browser,
        url,
        () =>
          Array.from(document.querySelectorAll('main article li'))
            .slice(0, 3)
            .map((item) => [
              item.querySelector('h3 a')?.href,
              item.innerText.replace(/\s+/g, ' '),
            ]),
        await response.text()
      );
      console.log(name, new Date().toISOString());
      for (const [href, text] of rows) {
        if (href && parseLinks([href]).length) {
          console.log(href, text);
        }
      }
    } catch (error) {
      console.warn(name, error.message);
    }
  }
});
