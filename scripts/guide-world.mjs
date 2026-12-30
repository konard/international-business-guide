// Factual names and codes from GLEIF, national guidance links from GOV.UK and the EU.
// Run with Node 24+ from the repository root.
import { writeFile } from 'node:fs/promises';
import { URL } from 'node:url';

import { collectLinks } from './guide-browser.mjs';

const gleif = 'https://api.gleif.org/api/v1/';
const advice = 'https://www.gov.uk/foreign-travel-advice';
const labels = new Intl.DisplayNames('en', {
  type: 'region',
  fallback: 'none',
});
const exceptions = {
  Naoero: 'NR',
  'The Gambia': 'GM',
  'St Helena, Ascension and Tristan da Cunha': 'SH',
  'Federated States of Micronesia': 'FM',
  'Trinidad and Tobago': 'TT',
  'The Bahamas': 'BS',
  'Bonaire/Sint Eustatius/Saba': 'BQ',
  Palestine: 'PS',
  'Bosnia and Herzegovina': 'BA',
  USA: 'US',
  Turkey: 'TR',
  "Côte d'Ivoire": 'CI',
  Congo: 'CG',
  'Democratic Republic of the Congo': 'CD',
  'Wallis and Futuna': 'WF',
  'Pitcairn Island': 'PN',
  'Antigua and Barbuda': 'AG',
  Macao: 'MO',
  'St Kitts and Nevis': 'KN',
  'St Lucia': 'LC',
  'St Martin and St Barthélemy': 'MF BL',
  'St Pierre & Miquelon': 'PM',
  'St Vincent and the Grenadines': 'VC',
  'Turks and Caicos Islands': 'TC',
  'Antarctica/British Antarctic Territory': 'AQ',
  'Hong Kong': 'HK',
  'South Georgia and the South Sandwich Islands': 'GS',
  'Cook Islands, Tokelau and Niue': 'CK TK NU',
  'São Tomé and Principe': 'ST',
};

async function json(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${response.status} from ${url}`);
  }
  return response.json();
}

async function list(resource) {
  const base = gleif + resource;
  let url = `${base}?page%5Bsize%5D=1000`;
  const rows = new Map();
  while (url) {
    const { data, links, meta } = await json(url);
    for (const { id, attributes } of data) {
      if (rows.has(id) || id !== attributes.code || !/^[A-Z0-9]+$/.test(id)) {
        throw new Error(`Unexpected ${resource} ID ${id}`);
      }
      rows.set(id, attributes);
    }
    url = links.next;
    if (
      url
        ? !url.startsWith(`${base}?`) || !data.length
        : rows.size !== meta.pagination.total
    ) {
      throw new Error(`Invalid ${resource} pagination`);
    }
  }
  return [...rows.values()];
}

function addTravel(world, children) {
  const codes = new Map();
  for (let i = 0; i < 676; i++) {
    const code = String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26));
    // CLDR also returns current names for retired codes, such as FX for France.
    codes.set(labels.of(code), new Intl.Locale(`en-${code}`).region);
  }
  const collectedAt = new Date().toISOString();
  for (const { details, web_url: url, withdrawn } of children) {
    if (withdrawn) {
      continue;
    }
    const name = details.country.name;
    const match = exceptions[name] ?? codes.get(name);
    if (!match || !url.startsWith(`${advice}/`)) {
      throw new Error(`Unknown GOV.UK destination ${name}`);
    }
    for (const code of match.split(' ')) {
      world(code).sources.push({
        kind: 'visa',
        title: 'UK FCDO travel advice · entry rules for British citizens',
        url,
        collectedAt,
      });
    }
  }
}

function isDestination(code) {
  return code && code !== 'EU' && code !== 'UN';
}

async function addAuthorities(world) {
  for (const a of await list('registration-authorities')) {
    const name =
      a.internationalName ||
      a.internationalOrganizationName ||
      a.localName ||
      a.localOrganizationName;
    if (!name) {
      continue;
    }
    const site = URL.parse(a.website);
    const url =
      site?.protocol === 'https:' && !site.username && !site.password
        ? site.href
        : null;
    for (const { countryCode, jurisdiction } of a.jurisdictions) {
      if (!isDestination(countryCode)) {
        continue;
      }
      world(countryCode).authorities.push({
        code: a.code,
        name: name.trim(),
        url,
        jurisdiction,
      });
    }
  }
}

async function addForms(world) {
  for (const f of await list('entity-legal-forms')) {
    if (!isDestination(f.countryCode) || f.status !== 'ACTV') {
      continue;
    }
    for (const { localName } of f.names) {
      const forms = world(f.countryCode).forms;
      if (
        localName &&
        !forms.some(
          (item) => item.code === f.code && item.name === localName.trim()
        )
      ) {
        forms.push({
          code: f.code,
          name: localName.trim(),
          jurisdiction: f.jurisdiction,
        });
      }
    }
  }
}

async function addEurope(world, page, category, kind, title) {
  const links = await collectLinks(page);
  const collectedAt = new Date().toISOString();
  const seen = new Set();
  for (const url of links) {
    const link = URL.parse(url);
    if (
      !link ||
      link.origin !== 'https://europa.eu' ||
      link.pathname !== '/youreurope/search-results/index_en.htm' ||
      link.searchParams.get('categories') !== category
    ) {
      continue;
    }
    const country = link.searchParams.get('countryCode');
    const code = country === 'EL' ? 'GR' : country;
    if (seen.has(code)) {
      continue;
    }
    seen.add(code);
    world(code).sources.push({ kind, title, url, collectedAt });
  }
  if (seen.size < 27) {
    throw new Error(`Incomplete Your Europe directory at ${page}`);
  }
}

const migrationRoutes = {
  'self-employed-worker': 'self-employed workers',
  'international-service-provider': 'international service providers',
  'intra-corporate-transferee-ict': 'intra-company transfers',
  'highly-qualified-worker': 'highly qualified workers',
  'employed-worker': 'employees',
  'family-member': 'family members',
};

// Match exact English URLs in the publisher's XML index. A listed route
// does not imply that the country issues that type of permit.
async function addMigration(countries) {
  const origin = 'https://home-affairs.ec.europa.eu';
  const response = await fetch(`${origin}/sitemap.xml`);
  if (!response.ok) {
    throw new Error(`EU migration sitemap returned ${response.status}`);
  }
  const xml = await response.text();
  const collectedAt = new Date().toISOString();
  const pages = new Set(
    [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1])
  );
  const base = `${origin}/policies/migration-and-asylum/eu-immigration-portal`;
  let covered = 0;
  for (const { name, sources } of countries.values()) {
    for (const [slug, label] of Object.entries(migrationRoutes)) {
      const url = `${base}/${slug}-${name.toLowerCase()}_en`;
      if (!pages.has(url)) {
        continue;
      }
      sources.push({
        kind: 'visa',
        title: `EU Immigration Portal · ${label}`,
        url,
        collectedAt,
      });
      if (slug === 'self-employed-worker') {
        covered++;
      }
    }
  }
  if (covered < 27) {
    throw new Error('Incomplete EU self-employment index');
  }
}

export async function collectWorld() {
  const countries = new Map();
  function world(code) {
    if (!/^[A-Z]{2}$/.test(code) || !labels.of(code)) {
      throw new Error(`Unknown jurisdiction ${code}`);
    }
    if (!countries.has(code)) {
      countries.set(code, {
        code,
        name: code === 'HK' ? 'Hong Kong' : labels.of(code),
        sources: [],
        forms: [],
        authorities: [],
      });
    }
    return countries.get(code);
  }
  addTravel(
    world,
    (await json('https://www.gov.uk/api/content/foreign-travel-advice')).links
      .children
  );
  await addAuthorities(world);
  const authoritiesAt = new Date().toISOString();
  await addForms(world);
  const formsAt = new Date().toISOString();
  for (const item of countries.values()) {
    if (item.authorities.length) {
      item.sources.push({
        kind: 'business',
        title: 'GLEIF · registration authorities',
        url: `${gleif}registration-authorities`,
        collectedAt: authoritiesAt,
      });
    }
    if (item.forms.length) {
      item.sources.push({
        kind: 'business',
        title: 'GLEIF · entity legal forms',
        url: `${gleif}entity-legal-forms`,
        collectedAt: formsAt,
      });
    }
  }
  await addEurope(
    world,
    'https://europa.eu/youreurope/citizens/residence/residence-rights/naturalisation/index_en.htm',
    'D5',
    'citizenship',
    'Your Europe · national guidance on naturalisation'
  );
  await addEurope(
    world,
    'https://europa.eu/youreurope/business/lifecycle/starting/startups/index_en.htm',
    'J1',
    'business',
    'Your Europe · starting a business'
  );
  await addMigration(countries);
  const rows = [...countries.values()];
  if (
    rows.filter((item) => item.authorities.length).length < 200 ||
    rows.filter((item) => item.forms.length).length < 100 ||
    rows.filter((item) =>
      item.sources.some((source) => source.url.startsWith(advice))
    ).length < 200
  ) {
    throw new Error('Incomplete world directory');
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

if (import.meta.main) {
  const rows = await collectWorld();
  await writeFile(
    'site/data/world.json',
    `[\n${rows.map((item) => JSON.stringify(item)).join(',\n')}\n]\n`
  );
}
