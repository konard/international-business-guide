/* global URL */
import { writeData } from './guide-data.mjs';
import { countryCodes, portalCodes } from './guide-countries.mjs';
import { collectLinks } from './guide-browser.mjs';

const uk =
  '/guidance/check-when-you-can-get-an-electronic-travel-authorisation-eta';
const directory = 'https://digitalgovernment.world/information-portals/';

// Match the named nationality list only. Other paragraphs include exceptions
// (notably Taiwan) that cannot be represented by a nationality alone.
export function etaCountries(body) {
  const start = body.indexOf('id="who-can-apply-now"');
  const end = body.indexOf('</ul>', start);
  if (start < 0 || end < 0) {
    throw new Error('Missing UK ETA nationality list');
  }
  const list = body.slice(start, end);
  const entries = [...list.matchAll(/<li>([^<]+)<\/li>/g)];
  const countries = entries.map(([, name]) => countryCodes.get(name.trim()));
  if (
    countries.some((code) => !code || code.length !== 2) ||
    new Set(countries).size !== countries.length ||
    countries.length < 60 ||
    countries.length !== list.split('<li').length - 1
  ) {
    throw new Error('Review UK ETA list format or nationality changes');
  }
  return countries;
}

// Only associate destinations with hosts listed in the UNCTAD directory.
// Local portals explicitly retain their city or province names.
export async function collectPortals() {
  const response = await fetch(`https://www.gov.uk/api/content${uk}`);
  if (!response.ok) {
    throw new Error(`GOV.UK returned ${response.status}`);
  }
  const countries = etaCountries((await response.json()).details.body);
  const eta = {
    countries,
    url: `https://www.gov.uk${uk}`,
    collectedAt: new Date().toISOString(),
  };
  const portals = [];
  for (const url of await collectLinks(directory)) {
    const { hostname, pathname } = new URL(url);
    const subdomain = hostname.split('.')[0];
    const code = portalCodes[subdomain];
    if (
      code &&
      hostname === `${subdomain}.eregulations.org` &&
      pathname === '/'
    ) {
      portals.push({ code, url });
    }
  }
  if (portals.length < 30) {
    throw new Error('Incomplete eRegulations index');
  }
  return { eta, portals, directory, collectedAt: new Date().toISOString() };
}

if (import.meta.main) {
  await writeData('portals', await collectPortals());
}
