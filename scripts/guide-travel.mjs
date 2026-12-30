import { commercialMarkets, countryCodes } from './guide-countries.mjs';
import { writeData } from './guide-data.mjs';

const sitemap = 'https://www.trade.gov/sitemap.xml';
const pagePrefix = `${sitemap}?page=`;
const directory = 'https://www.trade.gov/country-commercial-guides/';
const markets = new Map([
  ...Array.from(countryCodes, ([name, code]) => [
    name.toLowerCase().replaceAll(' ', '-'),
    code,
  ]),
  ...Object.entries(commercialMarkets),
]);

// Use published URLs only. Two chapters share a market name in the index,
// and the Hong Kong and Macau chapter reverses the usual slug order.
export function businessTravel(pages, collectedAt) {
  const records = new Map();
  for (const xml of pages) {
    for (const [, url] of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
      if (!url.startsWith(directory)) {
        continue;
      }
      const slug = url.slice(directory.length);
      // Both Suriname pages remain listed. The suffixed chapter was
      // published in August 2022, replacing the April 2022 text.
      if (slug === 'suriname-business-travel') {
        continue;
      }
      const market =
        slug === 'business-travel-hong-kong-macau'
          ? 'hong-kong-macau'
          : slug === 'suriname-business-travel-0'
            ? 'suriname'
            : slug.match(
                /^([a-z-]+)-business-travel(?:-(?:and-)?etiquette)?$/
              )?.[1];
      if (!market || market === 'eu' || market === 'united-nations') {
        continue;
      }
      const codes = markets.get(market);
      if (!codes) {
        throw new Error(`Review US business travel market ${market}`);
      }
      for (const code of codes.split(' ')) {
        if (records.has(code) && records.get(code).url !== url) {
          throw new Error(`Ambiguous US business travel chapter for ${code}`);
        }
        records.set(code, { code, url, collectedAt });
      }
    }
  }
  return [...records.values()].sort((a, b) =>
    a.code.localeCompare(b.code, 'en')
  );
}

async function readIndex(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Trade.gov sitemap returned HTTP ${response.status}`);
  }
  return response.text();
}

export async function collectTravel() {
  const index = await readIndex(sitemap);
  const pages = [];
  for (const [, url] of index.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    if (
      !url.startsWith(pagePrefix) ||
      !/^\d+$/.test(url.slice(pagePrefix.length)) ||
      pages.length >= 20
    ) {
      throw new Error('Review the Trade.gov sitemap index');
    }
    pages.push(await readIndex(url));
  }
  const rows = businessTravel(pages, new Date().toISOString());
  if (rows.length < 140) {
    throw new Error('Incomplete US business travel index');
  }
  return rows;
}

if (import.meta.main) {
  await writeData('travel', await collectTravel());
}
