import { createHash } from 'node:crypto';
/* global document */
import { parseLinks, visit, withBrowser } from './guide-browser.mjs';
import { readData, writeData } from './guide-data.mjs';

const citizenship =
  'https://constitutions.unwomen.org/en/search?f%5B0%5D=provisioncategory%3A677';
function extractPage() {
  const anchors = document.querySelectorAll(
    'a[data-drupal-facet-item-id^="unstatscountry-"]'
  );
  return {
    facets: [...anchors].map((link) => ({
      name: link.querySelector('.facet-item__value').textContent.trim(),
      url: link.href,
      count: Number(link.dataset.drupalFacetItemCount),
    })),
    next: document.querySelector('a[rel="next"].page-link')?.href,
    records: [...document.querySelectorAll('.provision-block')].map(
      (block) => ({
        category: block.querySelector('.category').textContent.trim(),
        name: block.querySelector('.language-country').textContent.trim(),
        text: block
          .querySelector('.language-English .field--name-field-provision-text')
          ?.innerText.replace(/\s+/g, ' ')
          .trim(),
      })
    ),
  };
}

// The UN Women search index delivers server-rendered pages via HTTPS.
// Parse the retrieved document at its original address with scripts and
// subresources disabled, preserving all relative facet and paging links.
export async function refreshCitizenship(
  browser,
  reviewed,
  request = fetch,
  report = console.warn
) {
  const pages = [];
  let url = citizenship;
  while (url) {
    const fetchPage = () =>
      request(url, {
        redirect: 'error',
        signal: AbortSignal.timeout(20000),
        headers: {
          'User-Agent':
            'InternationalBusinessGuide/1.0 (+https://github.com/konard/international-business-guide)',
        },
      });
    const response = await fetchPage().catch((error) => {
      if (error.name !== 'TimeoutError') {
        throw error;
      }
      report(`UN Women page ${pages.length + 1} timed out. Retrying once.`);
      return fetchPage();
    });
    if (process.env.GUIDE_DEBUG === '1') {
      console.error(
        `UN Women page ${pages.length + 1}: HTTP ${response.status} at ${url}`
      );
    }
    // A refusal before any observations can use the same dated records as
    // the offline build. Never discard partial evidence of a text change.
    if (
      response.status === 403 &&
      !pages.length &&
      reviewed.length === 184 &&
      reviewed.every((row) => /^[a-f0-9]{64}$/.test(row.digest))
    ) {
      report(
        'UN Women returned HTTP 403. Retaining 184 reviewed citizenship records with their original dates. Recheck the index from an authorized network.'
      );
      return reviewed;
    }
    if (!response.ok) {
      throw new Error(`UN Women returned ${response.status} at ${url}`);
    }
    const page = await visit(browser, url, extractPage, await response.text());
    if (
      !page.records.length ||
      page.records.some((r) => r.category !== 'Citizenship and Nationality')
    ) {
      throw new Error(`Unexpected UN Women response at ${url}`);
    }
    const collectedAt = new Date().toISOString();
    pages.push({ ...page, collectedAt });
    if (page.next && page.next !== `${citizenship}&page=${pages.length}`) {
      throw new Error(`Unexpected UN Women next page ${page.next}`);
    }
    url = page.next;
  }
  return citizenshipRows(pages, reviewed);
}

// Constitutional excerpts can predate later legislation. The catalogue notes
// identify routes to research. They are reviewed against the exact English
// source excerpts and cannot be republished on an unreviewed text change.
export function citizenshipRows(pages, countries) {
  const { facets } = pages[0];
  const links = new Set(parseLinks(facets.map((f) => f.url)));
  const matches = new Map();
  for (const { records, collectedAt } of pages) {
    for (const { name, text } of records) {
      if (!text) {
        throw new Error(`Missing English text for ${name}`);
      }
      if (!matches.has(name)) {
        matches.set(name, { texts: [], collectedAt });
      }
      matches.get(name).texts.push(text);
    }
  }
  if (matches.size !== countries.length) {
    throw new Error('Check UN Women country coverage');
  }
  const changed = [];
  const rows = countries.map(({ code, name, digest, detail }) => {
    const facet = facets.find((item) => item.name === name);
    const source = matches.get(name);
    if (
      !facet ||
      !links.has(facet.url) ||
      !facet.url.startsWith(`${citizenship}&f%5B1%5D=unstatscountry%3A`) ||
      source?.texts.length !== facet.count
    ) {
      throw new Error(`Incomplete citizenship index for ${name}`);
    }
    const observed = createHash('sha256')
      .update(JSON.stringify(source.texts.sort()))
      .digest('hex');
    if (observed !== digest) {
      changed.push(`${code} at ${facet.url} (observed SHA-256 ${observed})`);
    }
    return {
      code,
      name,
      digest,
      title: 'UN Women · constitutional database',
      url: facet.url,
      collectedAt: source.collectedAt,
      detail,
    };
  });
  if (changed.length) {
    throw new Error(
      `Review the changed citizenship provisions and update the summaries and digests together for ${changed.join(', ')}`
    );
  }
  return rows;
}

export async function collectCitizenship(reviewed) {
  const baseline = reviewed ?? (await readData('citizenship'));
  return withBrowser((browser) => refreshCitizenship(browser, baseline));
}

if (import.meta.main) {
  await writeData('citizenship', await collectCitizenship());
}
