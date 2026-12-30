/* global URL */
import { writeFile } from 'node:fs/promises';
import { parseLinks } from './guide-browser.mjs';

const base = 'https://www.gov.uk/foreign-travel-advice/';

// Only take referrals from the entry requirements section. The UK advice
// itself is passport-specific. Links can also point to consular contractors.
export function visaLinks(html) {
  const candidates = [];
  for (const [, url, label] of html.matchAll(
    /<a [^>]*href="(https:\/\/[^"]+)"[^>]*>(.*?)<\/a>/gs
  )) {
    if (
      !/visa|immigration|embassy|consulat|high commission|residence permit|foreign affairs|foreign ministry/i.test(
        label
      )
    ) {
      continue;
    }
    const link = URL.parse(url.replaceAll('&amp;', '&'));
    if (
      link &&
      link.hostname !== 'www.gov.uk' &&
      !link.username &&
      !link.password
    ) {
      candidates.push(link.href);
    }
  }
  return parseLinks(candidates);
}

export async function extract(url) {
  const endpoint = url.replace('gov.uk/', 'gov.uk/api/content/');
  const response = await fetch(endpoint, {
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    throw new Error(`GOV.UK returned ${response.status}`);
  }
  const data = await response.json();
  const part = data.details.parts.find(
    (item) => item.slug === 'entry-requirements'
  );
  if (!part || data.base_path !== new URL(url).pathname) {
    throw new Error('Review destination or entry requirements format');
  }
  return {
    url: `${url}/entry-requirements`,
    collectedAt: new Date().toISOString(),
    links: visaLinks(part.body),
  };
}

export async function collectVisas(world, previous = {}) {
  const grouped = new Map();
  for (const item of world) {
    const page = item.sources.find((source) => source.url.startsWith(base));
    if (page) {
      if (!grouped.has(page.url)) {
        grouped.set(page.url, []);
      }
      grouped.get(page.url).push(item.code);
    }
  }
  const urls = [...grouped.keys()];
  const results = {};
  let refreshed = 0;
  for (let i = 0; i < urls.length; i += 3) {
    const batch = urls.slice(i, i + 3);
    const rows = await Promise.allSettled(
      batch.map((url) => extract(url).catch(() => extract(url)))
    );
    for (const [index, row] of rows.entries()) {
      const url = batch[index];
      if (row.status === 'fulfilled') {
        refreshed++;
      } else {
        console.warn(
          `Unable to refresh entry links for ${url} (${row.reason.message})`
        );
      }
      for (const code of grouped.get(url)) {
        if (row.status === 'fulfilled') {
          results[code] = row.value;
        } else if (previous[code]) {
          results[code] = { ...previous[code], unavailable: true };
        }
      }
    }
  }
  if (refreshed < 180) {
    throw new Error(`Only ${refreshed} FCDO entry pages retrieved`);
  }
  return results;
}

if (import.meta.main) {
  const { default: world } = await import('../site/data/world.json', {
    with: { type: 'json' },
  });
  await writeFile(
    'site/data/visas.json',
    `${JSON.stringify(await collectVisas(world), null, 2)}\n`
  );
}
