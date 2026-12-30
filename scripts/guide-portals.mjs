/* global URL */
import { writeFile } from 'node:fs/promises';
import { collectLinks } from './guide-browser.mjs';

const uk =
  '/guidance/check-when-you-can-get-an-electronic-travel-authorisation-eta';
const directory = 'https://digitalgovernment.world/information-portals/';
const regions = new Intl.DisplayNames('en', { type: 'region' });
const names = {
  'Antigua and Barbuda': 'AG',
  'The Bahamas': 'BS',
  'Hong Kong Special Administrative Region': 'HK',
  'Macao Special Administrative Region': 'MO',
  'Federated States of Micronesia': 'FM',
  'St Kitts and Nevis': 'KN',
  'St Vincent and the Grenadines': 'VC',
};

// Match the named nationality list only. Other paragraphs include exceptions
// (notably Taiwan) that cannot be represented by a nationality alone.
export function etaCountries(body) {
  const start = body.indexOf('id="who-can-apply-now"');
  const end = body.indexOf('</ul>', start);
  if (start < 0 || end < 0) {
    throw new Error('Missing UK ETA nationality list');
  }
  const codes = new Map(Object.entries(names));
  for (let i = 0; i < 676; i++) {
    const code = String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26));
    codes.set(regions.of(code), new Intl.Locale(`en-${code}`).region);
  }
  const list = body.slice(start, end);
  const entries = [...list.matchAll(/<li>([^<]+)<\/li>/g)];
  const countries = entries.map(([, name]) => codes.get(name.trim()));
  if (
    countries.includes(undefined) ||
    countries.length < 60 ||
    countries.length !== list.split('<li').length - 1
  ) {
    throw new Error('Review UK ETA list format or nationality changes');
  }
  return countries;
}

// Only associate destinations with hosts listed in the UNCTAD directory.
// Local portals explicitly retain their city or province names.
const portalCodes = {
  armenia: 'AM',
  baghdad: 'IQ',
  bangladesh: 'BD',
  barranquilla: 'CO',
  benin: 'BJ',
  berazategui: 'AR',
  bhutan: 'BT',
  binhdinh: 'VN',
  bogota: 'CO',
  burkinafaso: 'BF',
  caboverde: 'CV',
  cameroun: 'CM',
  chubut: 'AR',
  colombia: 'CO',
  comoros: 'KM',
  costarica: 'CR',
  cotedivoire: 'CI',
  danang: 'VN',
  douala: 'CM',
  elsalvador: 'SV',
  ethiopia: 'ET',
  garoua: 'CM',
  gostivar: 'MK',
  guineebissau: 'GW',
  haiduong: 'VN',
  hanoi: 'VN',
  hochiminhcity: 'VN',
  honduras: 'HN',
  kazakhstan: 'KZ',
  kenya: 'KE',
  erbil: 'IQ',
  kyrgyzstan: 'KG',
  ldz: 'AR',
  lesotho: 'LS',
  libya: 'LY',
  mali: 'ML',
  manizales: 'CO',
  montenegro: 'ME',
  moscow: 'RU',
  nicaragua: 'NI',
  niger: 'NE',
  oriental: 'MA',
  panama: 'PA',
  phuyen: 'VN',
  rabat: 'MA',
  rwanda: 'RW',
  sansalvador: 'SV',
  santaana: 'SV',
  senegal: 'SN',
  tanzania: 'TZ',
  togo: 'TG',
  vietnam: 'VN',
  vinhphuc: 'VN',
  yaounde: 'CM',
};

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
  await writeFile(
    'site/data/portals.json',
    `${JSON.stringify(await collectPortals(), null, 2)}\n`
  );
}
