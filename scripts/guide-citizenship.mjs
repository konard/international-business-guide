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
async function readPage(browser, url) {
  const response = await fetch(url, { redirect: 'error' });
  if (!response.ok) {
    throw new Error(`UN Women returned ${response.status} at ${url}`);
  }
  return visit(browser, url, extractPage, await response.text());
}

async function collectPages(browser) {
  const pages = [];
  let url = citizenship;
  while (url) {
    const page = await readPage(browser, url);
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
  return pages;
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

export async function collectCitizenship() {
  return citizenshipRows(
    await withBrowser(collectPages),
    await readData('citizenship')
  );
}

if (import.meta.main) {
  await writeData('citizenship', await collectCitizenship());
}
