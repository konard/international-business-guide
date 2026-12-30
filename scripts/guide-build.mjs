/* global URL */
import {
  mkdir,
  readFile,
  readdir,
  writeFile,
  copyFile,
} from 'node:fs/promises';
import assert from 'node:assert/strict';
import { parseLinoCatalogs } from 'lino-i18n/browser';
import { encodeLine } from 'lino-objects-codec';
import { readData as data } from './guide-data.mjs';
import { Parser } from 'links-notation';
import { readTokens, resolveTokens, toCss } from '@link-foundation/ui/tokens';
import { parseRates } from './guide-rates.mjs';

const read = (path) => readFile(`site/${path}`, 'utf8');

export async function snapshot() {
  const profiles = {};
  for (const file of (await readdir('site/data/profiles')).sort()) {
    if (file.endsWith('.lino')) {
      const profile = await data(`profiles/${file.slice(0, -5)}`);
      assert.equal(file, `${profile.code}.lino`);
      profiles[profile.code] = profile;
    }
  }
  const graph = new Parser().parse(await read('guide.lino'));
  const rules = Object.fromEntries(
    graph.map(({ id, values }) => [id, values.map((value) => value.id)])
  );
  return {
    rules,
    messages: Object.fromEntries(
      parseLinoCatalogs(await read('messages.lino')).map(
        ({ locale, translations }) => [locale, translations]
      )
    ),
    profiles,
    es: {
      ...(await data('es/profiles')),
      ...(await data('es/citizenship')),
      ...(await data('es/providers')),
    },
    references: await data('references'),
    checks: await data('review'),
    world: await data('world'),
    schengen: await data('schengen'),
    visas: await data('visas'),
    offices: await data('offices'),
    travel: await data('travel'),
    entry: await data('entry'),
    citizenship: await data('citizenship'),
    providers: await data('providers'),
    unverified: await data('unverified'),
    rates: await data('rates'),
    portals: await data('portals'),
  };
}

export function https(url) {
  const parsed = new URL(url);
  assert.ok(
    parsed.protocol === 'https:' && !parsed.username && !parsed.password,
    url
  );
}

function source({ title, url, collectedAt }) {
  assert.ok(title?.trim() && Number.isFinite(Date.parse(collectedAt)), url);
  https(url);
}

function validateProfile(profile, rules) {
  const types = new Set();
  for (const entity of profile.entities) {
    assert.ok(
      rules.entities.includes(entity.type) && !types.has(entity.type),
      profile.code
    );
    types.add(entity.type);
    assert.ok(
      entity.name &&
        entity.steps.length &&
        entity.assisted.length &&
        entity.feeNote
    );
    assert.ok(
      entity.fee === null || (Number.isFinite(entity.fee) && entity.fee >= 0)
    );
  }
  for (const type of ['company', 'sole', 'nonprofit']) {
    assert.ok(types.has(type), `${profile.code} missing ${type}`);
  }
  assert.ok(profile.migration.length);
  for (const entry of [...profile.entities, ...profile.migration]) {
    assert.ok(entry.sources.length, profile.code);
    for (const link of entry.sources) {
      source({ ...link, collectedAt: profile.collectedAt });
    }
  }
}

function validateTranslations(guide) {
  for (const group of [
    'companySteps',
    'soleSteps',
    'nonprofitSteps',
    'otherSteps',
    'agentSteps',
  ]) {
    assert.ok(guide.rules[group].length >= 3);
    for (const key of guide.rules[group]) {
      assert.ok(guide.messages.en[key] && guide.messages.es[key], key);
    }
  }
  const strings = [
    ...guide.citizenship.map(({ detail }) => detail),
    ...[...guide.providers, ...guide.unverified].map(({ note }) => note),
  ];
  for (const profile of Object.values(guide.profiles)) {
    for (const item of profile.entities) {
      strings.push(...item.steps, ...item.assisted, item.feeNote);
    }
    for (const item of profile.migration) {
      strings.push(item.title, item.detail);
    }
  }
  for (const value of strings) {
    assert.ok(
      guide.es[value]?.trim(),
      `Missing Spanish translation of ${value}`
    );
  }
}

export function validate(guide) {
  const { profiles, rules, world, rates, providers, unverified, portals } =
    guide;
  const destinations = new Set(world.map((item) => item.code));
  assert.ok(world.length >= 195 && destinations.size === world.length);
  assert.equal(rules.EU.length, 27);
  parseRates(
    Object.entries(rates.rates).map(([isoA3Code, value]) => ({
      isoA3Code,
      value,
    }))
  );
  source({ ...rates, title: 'InforEuro' });
  source({ ...portals.eta, title: 'UK ETA' });
  assert.ok(portals.eta.countries.every((code) => destinations.has(code)));
  source({
    url: portals.directory,
    collectedAt: portals.collectedAt,
    title: 'UNCTAD',
  });
  for (const portal of portals.portals) {
    https(portal.url);
    assert.ok(destinations.has(portal.code));
  }
  for (const item of world) {
    assert.ok(/^[A-Z]{2}$/.test(item.code) && item.sources.length, item.code);
    item.sources.forEach(source);
    for (const authority of item.authorities) {
      if (authority.url) {
        https(authority.url);
      }
    }
  }
  for (const profile of Object.values(profiles)) {
    assert.ok(
      destinations.has(profile.code) && rates.rates[profile.currency],
      profile.code
    );
    validateProfile(profile, rules);
  }
  validateProviders(providers, unverified, destinations, rates, rules);
  validateResearch(guide, destinations);
  validateTranslations(guide);
  for (const item of Object.values(guide.references)) {
    source(item);
    if (item.code) {
      assert.ok(destinations.has(item.code));
    }
  }
  return guide;
}

function validateCommerce(guide, destinations) {
  for (const records of [guide.offices, guide.travel]) {
    const codes = new Set(records.map((row) => row.code));
    assert.ok(codes.size >= 140 && codes.size === records.length);
    for (const row of records) {
      assert.ok(destinations.has(row.code));
      source({ ...row, title: 'International Trade Administration' });
    }
  }
  for (const row of guide.offices) {
    assert.ok(row.en?.trim() && row.es?.trim() && row.es !== row.en, row.code);
    assert.ok(
      Number.isFinite(Date.parse(row.published)) &&
        Date.parse(row.published) <= Date.parse(row.collectedAt),
      row.code
    );
  }
}

function validateResearch(guide, destinations) {
  validateCommerce(guide, destinations);
  source(guide.schengen);
  assert.equal(Object.keys(guide.schengen.rules).length, 168);
  for (const [code, rule] of Object.entries(guide.schengen.rules)) {
    assert.ok(destinations.has(code) && !guide.rules.EU.includes(code), code);
    assert.ok(guide.messages.en[rule] && guide.messages.es[rule], rule);
  }
  assert.ok(Object.keys(guide.visas).length >= 180);
  for (const [code, entry] of Object.entries(guide.visas)) {
    assert.ok(destinations.has(code));
    source({ ...entry, title: 'FCDO' });
    entry.links.forEach(https);
  }
  source(guide.entry);
  const codes = Object.keys(guide.entry.economies);
  assert.equal(codes.length, 101);
  assert.ok(codes.every((code) => destinations.has(code)));
  const indicators = Object.entries(guide.rules)
    .filter(([id]) => id.startsWith('survey'))
    .flatMap(([, fields]) => fields)
    .sort();
  for (const survey of Object.values(guide.entry.economies)) {
    assert.deepEqual(Object.keys(survey).sort(), indicators);
  }
  assert.equal(new Set(guide.citizenship.map((row) => row.code)).size, 184);
  for (const row of guide.citizenship) {
    assert.ok(destinations.has(row.code) && row.detail);
    source(row);
  }
}

function validateProviders(providers, unverified, destinations, rates, rules) {
  for (const item of [...providers, ...unverified]) {
    source({ ...item, title: item.name });
    https(item.addressUrl);
    if (item.registry) {
      source(item.registry);
    }
    assert.ok(rules.entities.includes(item.type));
    assert.ok(
      destinations.has(item.code) && rates.rates[item.currency],
      item.name
    );
    assert.ok(
      (item.price === null ||
        (Number.isFinite(item.price) && item.price >= 0)) &&
        item.legalName &&
        item.note
    );
    assert.ok([true, false, null].includes(item.includesFiling));
    assert.equal(
      Boolean(item.address?.trim()),
      providers.includes(item),
      item.name
    );
  }
}

export async function build(guide, directory = 'dist') {
  validate(guide);
  const theme = readTokens(await read('theme.lino'));
  const tokens = resolveTokens(theme.sets, 'atlas');
  assert.deepEqual([...theme.diagnostics, ...tokens.diagnostics], []);
  await mkdir(directory, { recursive: true });
  const bundle = await Bun.build({
    entrypoints: ['site/app.js'],
    target: 'browser',
    outdir: directory,
    minify: true,
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  if (!bundle.success) {
    throw new AggregateError(bundle.logs, 'Unable to bundle Business Atlas');
  }
  for (const file of ['index.html', 'harbor.svg', 'world.svg', 'atlas.svg']) {
    await copyFile(`site/${file}`, `${directory}/${file}`);
  }
  await writeFile(
    `${directory}/style.css`,
    toCss(tokens) + (await read('style.css'))
  );
  await writeFile(`${directory}/guide.lino`, encodeLine({ obj: guide }));
  console.log(
    `Built ${guide.world.length} destinations, ${Object.keys(guide.profiles).length} profiles and ${guide.providers.length} offers.`
  );
}

if (import.meta.main) {
  await build(await snapshot());
}
