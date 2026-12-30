import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { citizenshipRows } from '../scripts/guide-citizenship.mjs';
import { readFileSync } from 'node:fs';
import { describe, it } from 'test-anywhere';
import { parse } from 'yaml';
import {
  convert,
  estimate,
  languagePreference,
  passportRoute,
  quote,
  rankOffers,
} from '../site/model.js';
import { decode, encodeLine } from 'lino-objects-codec';
import { translator } from '../site/messages.js';
import { snapshot, validate } from '../scripts/guide-build.mjs';
import { parseRates } from '../scripts/guide-rates.mjs';
import { entrySurvey } from '../scripts/guide-entry.mjs';

const rates = { EUR: 1, GBP: 0.8, USD: 1.2 };
const profile = { code: 'GB', currency: 'GBP' };
const company = { type: 'company', fee: 100 };

describe('Business Atlas', () => {
  it('selects language independently of nationality and checks both sides of EU mobility', () => {
    assert.equal(languagePreference(['fr', 'es-MX', 'en']), 'es');
    assert.equal(languagePreference([]), 'en');
    const eu = ['FR', 'DE'];
    assert.equal(passportRoute('', 'FR', eu), 'choose');
    assert.equal(passportRoute('DE', 'DE', eu), 'national');
    assert.equal(passportRoute('FR', 'DE', eu), 'freeMovement');
    assert.equal(passportRoute('FR', 'GB', eu), 'foreign');
    assert.equal(passportRoute('GB', 'DE', eu), 'foreign');
  });
  it('converts through the euro, rejects missing rates and preserves unpriced inputs', () => {
    assert.equal(convert(80, 'GBP', 'USD', rates), 120);
    assert.throws(() => convert(2, 'GBP', 'JPY', rates));
    assert.deepEqual(quote(profile, company, null, 'USD', rates), {
      filing: 150,
      agent: null,
    });
    const offer = { currency: 'GBP', price: 0, includesFiling: true };
    assert.deepEqual(quote(profile, company, offer, 'USD', rates), {
      filing: 0,
      agent: 0,
    });
    assert.deepEqual(
      quote(
        profile,
        company,
        { ...offer, includesFiling: null, price: null },
        'USD',
        rates
      ),
      { filing: null, agent: null }
    );
    assert.equal(
      quote(undefined, { fee: null }, null, 'GBP', rates).filing,
      null
    );
  });
  it('ranks comparable costs within country and structure and excludes unverified addresses', () => {
    const base = {
      code: 'GB',
      type: 'company',
      name: 'Firm',
      currency: 'GBP',
      address: 'Published',
      includesFiling: false,
    };
    const rows = Array.from({ length: 12 }, (_, price) => ({ ...base, price }));
    const included = {
      ...base,
      price: 120,
      currency: 'USD',
      includesFiling: true,
      name: 'Bundled',
    };
    const offers = rankOffers(
      [
        ...rows,
        included,
        { ...included, price: 0, address: null },
        { ...included, price: 0, code: 'US' },
        { ...included, price: 0, type: 'nonprofit' },
      ],
      profile,
      company,
      rates
    );
    assert.equal(offers.length, 10);
    assert.equal(offers[0], included);
    assert.deepEqual(offers.slice(1), rows.slice(0, 9));
  });
  it('includes both tickets and separate day and night counts and rejects invalid totals', () => {
    const budget = {
      filing: 30,
      agent: 10,
      translation: 1,
      address: 2,
      tax: 3,
      outbound: 110,
      inbound: 75,
      transport: 15,
      visa: 25,
      insurance: 5,
      accommodation: 40,
      nights: 3,
      living: 20,
      days: 4,
      other: 8,
    };
    assert.deepEqual(estimate(budget), {
      setup: 46,
      travel: 230,
      stay: 200,
      other: 8,
      total: 484,
    });
    for (const invalid of [
      { nights: 1.5 },
      { days: -1 },
      { living: NaN },
      { tax: Infinity },
      { living: Number.MAX_VALUE },
    ]) {
      assert.throws(() => estimate({ ...budget, ...invalid }), RangeError);
    }
  });
});

describe('Guide sources and publication', () => {
  it('validates the complete offline guide, including both routes, evidence, offer types and translations', async () => {
    const guide = validate(await snapshot());
    assert.deepEqual(guide.rules.routes, ['direct', 'assisted']);
    assert.ok(
      guide.world.length >= 240 && Object.keys(guide.profiles).length >= 15
    );
    assert.equal(guide.citizenship.length, 184);
    assert.ok(guide.portals.eta.countries.includes('US'));
    assert.ok(guide.entry.economies.AO.standard);
    assert.equal(guide.entry.economies.AO.foreignDays, 15);
    assert.equal(guide.entry.economies.AO.ownerDeadline, null);
    assert.equal(guide.entry.economies.AO.staff, true);
    assert.equal(guide.entry.economies.AO.shareLimit, false);
    assert.equal(Object.keys(guide.entry.economies.AO).length, 46);
    assert.equal(guide.entry.economies.AO.foreignCost, 11000);
    assert.equal(guide.entry.economies.EC.domesticCost, 0);
    assert.equal(guide.entry.economies.EC.foreignCost, 110);
    assert.equal(guide.entry.economies.AO.operatingLicence, true);
    assert.equal(guide.entry.economies.AO.currencyAccount, true);
    const keys = [
      ...guide.rules.entities,
      ...guide.rules.budget,
      ...guide.rules.registryQuestions.map((key) => `${key}Check`),
      ...Object.keys(guide.entry.economies.AO),
    ];
    for (const lang of ['en', 'es']) {
      const translate = translator(guide.messages, lang);
      for (const key of keys) {
        assert.ok(guide.messages[lang][key]);
        assert.equal(translate(key), guide.messages[lang][key]);
      }
    }
    for (const item of guide.providers) {
      assert.ok(
        guide.profiles[item.code].entities.some((e) => e.type === item.type),
        item.name
      );
    }
    const firms = rankOffers(
      guide.providers,
      profile,
      company,
      guide.rates.rates
    );
    assert.equal(firms.length, 10);
    assert.equal(
      new Set(firms.map((row) => row.registry?.url).filter(Boolean)).size,
      10
    );
    for (const type of ['company', 'other']) {
      const french = rankOffers(
        guide.providers,
        guide.profiles.FR,
        { type, fee: null },
        guide.rates.rates
      );
      assert.equal(french.length, 10);
      assert.equal(french.filter((row) => row.registry).length, 8);
    }
    assert.ok(guide.unverified.some((item) => item.name === 'Statrys'));
    const disputed = guide.unverified.filter(({ code }) => code === 'GB');
    assert.deepEqual(disputed.map(({ name }) => name).sort(), [
      'Osome',
      'Smart Formations',
    ]);
    for (const offer of disputed) {
      assert.ok(guide.checks[offer.registry.url]);
      assert.equal(offer.address, null);
    }
    assert.equal(new Set(guide.rules.Schengen).size, 29);
    assert.ok(
      guide.visas.SO.links.some((url) => url === 'https://etas.gov.so/')
    );
    validate(guide);
    const step = guide.profiles.GB.entities[0].steps[0];
    const translation = guide.es[step];
    delete guide.es[step];
    assert.throws(() => validate(guide), /Missing Spanish translation/);
    guide.es[step] = translation;
    guide.profiles.GB.entities[0].sources[0].url = 'javascript:alert(1)';
    assert.throws(() => validate(guide));
  });
  it('round trips every guide relation, including unknown amounts and bilingual text', async () => {
    const guide = await snapshot();
    const notation = encodeLine({ obj: guide });
    assert.ok(notation.startsWith('('));
    assert.deepEqual(decode({ notation }), guide);
    assert.deepEqual(
      Object.keys(guide.messages.es).sort(),
      Object.keys(guide.messages.en).sort()
    );
  });
  it('publishes constitutional summaries only while the exact linked provisions match', async () => {
    const [source] = (await snapshot()).citizenship;
    const { name, url } = source;
    const record = {
      ...source,
      digest: createHash('sha256').update('["reviewed"]').digest('hex'),
    };
    const pages = [
      {
        facets: [{ name, url, count: 1 }],
        collectedAt: source.collectedAt,
        records: [{ name, text: 'reviewed' }],
      },
    ];
    assert.deepEqual(citizenshipRows(pages, [record]), [record]);
    pages[0].records[0].text = 'amended';
    assert.throws(() => citizenshipRows(pages, [record]), /Review the changed/);
  });
  it('rejects incomplete inputs and unexpected archive data', async () => {
    assert.throws(
      () => parseRates([{ isoA3Code: 'EUR', value: 1 }]),
      /Incomplete/
    );
    assert.throws(
      () => parseRates([{ isoA3Code: 'USD', value: 0 }]),
      /Invalid/
    );
    assert.throws(() => entrySurvey(new Uint8Array(), []), /Review/);
    const { etaCountries } = await import('../scripts/guide-portals.mjs');
    assert.throws(() => etaCountries('<p>Unexpected page</p>'), /Missing/);
    const { parseLinks } = await import('../scripts/guide-browser.mjs');
    assert.deepEqual(
      parseLinks([
        'http://example.com/',
        'javascript:alert(1)',
        'https://example.com/',
        'https://example.com/',
      ]),
      ['https://example.com/']
    );
  });
});

describe('Passport and visa sources', () => {
  it('links the correct commercial chapters and rejects unknown travel markets', async () => {
    const { businessTravel } = await import('../scripts/guide-travel.mjs');
    const directory = 'https://www.trade.gov/country-commercial-guides/';
    const sample = (...slugs) =>
      businessTravel(
        [slugs.map((name) => `<loc>${directory}${name}</loc>`).join('')],
        '2026-12-30T10:00:00Z'
      );
    const rows = sample(
      'business-travel-hong-kong-macau',
      'suriname-business-travel',
      'suriname-business-travel-0',
      'italy-power-generation',
      'el-salvador-business-travel',
      'cote-divoire-business-travel-and-etiquette'
    );
    assert.deepEqual(
      rows.map((row) => row.code),
      ['CI', 'HK', 'MO', 'SR', 'SV']
    );
    assert.equal(rows[3].url, `${directory}suriname-business-travel-0`);
    assert.throws(() => sample('unknown-business-travel'), /market/);
    assert.throws(
      () =>
        sample(
          'canada-business-travel',
          'canada-business-travel-and-etiquette'
        ),
      /Ambiguous/
    );
    const guide = validate(await snapshot());
    assert.ok(guide.travel.length >= 153);
    assert.ok(guide.offices.length >= 150);
    const office = (code) => guide.offices.find((row) => row.code === code);
    assert.equal(office('MO').url, office('HK').url);
    assert.notEqual(office('MO').en, office('HK').en);
    assert.match(office('KE').en, /Registrar of Companies/);
    assert.ok(guide.offices.every((row) => guide.checks[row.url]));
    office('KE').es = '';
    assert.throws(() => validate(guide), /KE/);
  });
  it('distinguishes both visa annexes and the conditions on specific passports', async () => {
    const { annexRules } = await import('../scripts/guide-schengen.mjs');
    const { schengen, rules } = validate(await snapshot());
    const list = schengen.rules;
    assert.equal(list.IN, 'annexI');
    assert.equal(list.VU, 'annexI');
    assert.equal(list.BR, 'annexII');
    assert.equal(list.GE, 'biometric');
    assert.equal(list.UA, 'biometric');
    assert.equal(list.HK, 'regional');
    assert.equal(list.TW, 'identityNumber');
    assert.equal(list.PW, 'agreement');
    assert.ok(rules.EU.every((code) => !list[code]));
    assert.throws(() => annexRules({ required: [], exempt: [] }), /coverage/);
  });
  it('keeps current region codes when Bun also recognises retired aliases', async () => {
    const { etaCountries } = await import('../scripts/guide-portals.mjs');
    const { world, portals } = await snapshot();
    const labels = new Intl.DisplayNames('en', { type: 'region' });
    const codes = portals.eta.countries.filter(
      (code) => !['HK', 'MO'].includes(code)
    );
    const items = codes.map((code) => `<li>${labels.of(code)}</li>`).join('');
    assert.deepEqual(
      etaCountries(`<ul id="who-can-apply-now">${items}</ul>`),
      codes
    );
    const { countryCodes } = await import('../scripts/guide-countries.mjs');
    for (const code of ['FR', 'BF', 'BJ', 'RU', 'RS', 'TL']) {
      assert.equal(countryCodes.get(labels.of(code)), code);
      assert.ok(world.some((row) => row.code === code));
    }
  });
  it('parses only explicit visa referrals and the unique online fee', async () => {
    const { visaLinks } = await import('../scripts/guide-visas.mjs');
    assert.deepEqual(
      visaLinks(
        [
          '<a href="https://embassy.example/a?b=1&amp;c=2">Embassy</a>',
          '<a href="https://www.gov.uk/visa">Visa</a>',
          '<a href="https://user@example.org/">visa</a>',
          '<a href="https://example.org/">Medical care</a>',
        ].join('')
      ),
      ['https://embassy.example/a?b=1&c=2']
    );
    const { incorporationFee } = await import('../scripts/guide-refresh.mjs');
    const slug = 'register-your-company';
    const text = 'It costs £100 and can be paid by debit or credit card.';
    assert.equal(
      incorporationFee([{ slug, body: `${text} By post £124.` }]),
      100
    );
    for (const body of ['', text + text, 'It costs £124 by post.']) {
      assert.throws(() => incorporationFee([{ slug, body }]), /Review/);
    }
  });
});

describe('Guide refresh and delivery', () => {
  it('hashes the handbook as it arrives, without reading a large PDF into memory', async () => {
    const { pdfDigest } = await import('../scripts/guide-refresh.mjs');
    const url = 'https://example.org/handbook.pdf';
    const chunks = ['%PDF-1.7', ' content', ' %%EOF'].map((value) =>
      Buffer.from(value)
    );
    const response = {
      ok: true,
      headers: { get: () => 'application/pdf' },
      body: chunks,
      arrayBuffer() {
        throw new Error('Buffered the entire download');
      },
    };
    const digest = await pdfDigest(url, async () => response);
    assert.equal(
      digest,
      createHash('sha256').update(Buffer.concat(chunks)).digest('hex')
    );
    await assert.rejects(
      pdfDigest(url, async () => ({ ...response, body: [] })),
      /empty/i
    );
    await assert.rejects(
      pdfDigest(url, async () => ({ ...response, ok: false })),
      /unavailable/
    );
  });

  it('checks active French offices by SIREN and rejects protected, missing or inactive records', async () => {
    const { registeredOffice } = await import('../scripts/guide-refresh.mjs');
    const siren = '123456789';
    const companyRecord = {
      siren,
      nom_raison_sociale: 'EXAMPLE',
      etat_administratif: 'A',
      siege: { adresse: 'PUBLIC OFFICE' },
    };
    const data = {
      results: [{ ...companyRecord, siren: '111111111' }, companyRecord],
    };
    assert.deepEqual(registeredOffice(data, siren), {
      siren,
      name: 'EXAMPLE',
      address: 'PUBLIC OFFICE',
    });
    assert.throws(() => registeredOffice(data, '999999999'), /SIREN/);
    for (const change of [
      { siege: null },
      { siege: { adresse: '[PROTÉGÉ]' } },
      { etat_administratif: 'C' },
    ]) {
      assert.throws(
        () =>
          registeredOffice(
            { results: [{ ...companyRecord, ...change }] },
            siren
          ),
        /SIREN/
      );
    }
  });

  it('rechecks every unique curated source without renewing reviewed dates', async () => {
    const { audit, reviewSources } =
      await import('../scripts/guide-refresh.mjs');
    const guide = await snapshot();
    const before = guide.providers[0].collectedAt;
    const urls = reviewSources(guide);
    assert.deepEqual(Object.keys(guide.checks).sort(), [...urls].sort());
    for (const record of Object.values(guide.checks)) {
      assert.match(record.digest, /^[a-f0-9]{64}$/);
      assert.ok(Number.isFinite(Date.parse(record.checkedAt)));
    }
    guide.checks[urls[1]] = { digest: 'before' };
    const calls = [];
    const warnings = [];
    const checks = await audit(
      guide,
      null,
      (_browser, url) => {
        calls.push(url);
        if (url === urls[0]) {
          throw new Error('offline');
        }
        return { digest: 'after', checkedAt: '2030-01-01T00:00:00Z' };
      },
      (message) => warnings.push(message)
    );
    assert.equal(warnings.length, 1);
    assert.ok(warnings[0].includes(urls[0]) && warnings[0].includes('offline'));
    assert.deepEqual(calls, urls);
    assert.ok(checks[urls[0]].unavailable);
    assert.ok(checks[urls[1]].changed);
    assert.ok(checks[guide.providers[0].addressUrl]);
    assert.ok(checks[guide.unverified[0].url]);
    assert.equal(guide.providers[0].collectedAt, before);
  });
  it('checks the deployed bundle and limits publication to main', () => {
    const workflow = parse(
      readFileSync('.github/workflows/example-app.yml', 'utf8')
    );
    assert.equal(
      workflow.on.workflow_dispatch.inputs.refresh_guide.type,
      'boolean'
    );
    assert.ok(workflow.on.schedule[0].cron);
    const build = workflow.jobs['web-build'];
    const setupBun = build.steps.findIndex(
      (step) => step.uses === './.github/actions/setup-bun'
    );
    assert.ok(setupBun >= 0);
    assert.ok(
      build.steps
        .slice(0, setupBun)
        .some((step) => /apt-get install .*\bunzip\b/.test(step.run)),
      'The Playwright container needs unzip before setup-bun'
    );
    assert.ok(build.steps.some((step) => step.run === 'bun run guide:refresh'));
    assert.ok(
      build.steps.some((step) => step.run?.includes('bun run guide:smoke'))
    );
    assert.equal(
      build.steps.find((step) => step.id === 'pages-artifact').with.path,
      'dist'
    );
    assert.match(workflow.jobs['pages-deploy'].if, /refs\/heads\/main/);
  });
});

it('uses the entire dated baseline only for an initial UN Women refusal', async () => {
  const { refreshCitizenship } =
    await import('../scripts/guide-citizenship.mjs');
  const { citizenship } = await snapshot();
  const baseline = JSON.stringify(citizenship);
  const messages = [];
  const denied = async (_url, options) => {
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal);
    return new globalThis.Response(null, { status: 403 });
  };
  const rows = await refreshCitizenship(null, citizenship, denied, (message) =>
    messages.push(message)
  );
  assert.equal(rows.length, 184);
  assert.equal(JSON.stringify(rows), baseline);
  assert.match(messages.join(' '), /403.*184.*dates/);
  let attempts = 0;
  const timeout = async () => {
    attempts++;
    throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
  };
  await assert.rejects(
    refreshCitizenship(null, citizenship, timeout, (msg) => messages.push(msg)),
    /timed out/
  );
  assert.equal(attempts, 2);
  await assert.rejects(refreshCitizenship(null, [], denied), /403/);
  await assert.rejects(
    refreshCitizenship(
      null,
      citizenship,
      async () => new globalThis.Response(null, { status: 404 })
    ),
    /404/
  );
  await assert.rejects(
    refreshCitizenship(null, citizenship, async () => {
      throw new Error('network');
    }),
    /network/
  );
});

it('distinguishes a partial source review from missing or unusable evidence', async () => {
  const { reviewSources, reviewSummary } =
    await import('../scripts/guide-refresh.mjs');
  const guide = await snapshot();
  const urls = reviewSources(guide);
  const checks = { ...guide.checks };
  const checkedAt = checks[urls[0]].checkedAt;
  const report = () => reviewSummary(guide, checks, true);
  delete checks[urls[0]];
  assert.throws(report, /Incomplete/);
  checks[urls[0]] = { digest: 'broken', checkedAt };
  assert.throws(report, /Invalid/);
  checks[urls[0]] = { unavailable: true, checkedAt };
  checks[urls[1]] = { ...checks[urls[1]], changed: true };
  assert.throws(report, /Invalid/);
  checks[urls[1]].digest = 'f'.repeat(64);
  assert.ok(
    report().includes(
      `${urls.length - 1} of ${urls.length}, 1 unavailable, 1 changed`
    )
  );
  assert.match(report(), /184 retained/);
  assert.match(reviewSummary(guide, checks, false), /184 refreshed/);
  for (const url of urls) {
    checks[url] = { unavailable: true, checkedAt };
  }
  assert.throws(report, /No curated source/);
});
