/* global document, URL */
import { documentText } from './guide-data.mjs';
import { appendFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { build, snapshot, validate } from './guide-build.mjs';
import { collectCitizenship } from './guide-citizenship.mjs';
import { collectEntry } from './guide-entry.mjs';
import { collectRates } from './guide-rates.mjs';
import { collectSchengen } from './guide-schengen.mjs';
import { collectPortals } from './guide-portals.mjs';
import { collectTravel } from './guide-travel.mjs';
import { collectVisas } from './guide-visas.mjs';
import { collectWorld } from './guide-world.mjs';
import { visit, withBrowser } from './guide-browser.mjs';

export function reviewSources(guide) {
  const links = new Set();
  for (const profile of Object.values(guide.profiles)) {
    for (const section of [...profile.entities, ...profile.migration]) {
      section.sources.forEach(({ url }) => links.add(url));
    }
  }
  for (const offer of [...guide.providers, ...guide.unverified]) {
    links.add(offer.url);
    links.add(offer.addressUrl);
    if (offer.registry) {
      links.add(offer.registry.url);
    }
  }
  guide.offices.forEach(({ url }) => links.add(url));
  Object.values(guide.references).forEach(({ url }) => links.add(url));
  return [...links];
}

const registration =
  'https://www.gov.uk/limited-company-formation/register-your-company';

export function incorporationFee(parts) {
  const chapter = parts.find(({ slug }) => slug === 'register-your-company');
  const costs = [
    ...(chapter?.body ?? '').matchAll(
      /It costs £([0-9]+(?:\.[0-9]{2})?) and can be paid by debit or credit card\./g
    ),
  ];
  if (costs.length !== 1 || Number(costs[0][1]) <= 0) {
    throw new Error('Review the GOV.UK online incorporation charge');
  }
  return Number(costs[0][1]);
}

// Only the office, corporate name and active status corroborate a legal
// notice. Ignore unrelated changes to staff counts and publication dates.
export function registeredOffice({ results }, siren) {
  const record = results?.find((item) => item.siren === siren);
  const address = record?.siege?.adresse;
  if (
    !record?.nom_raison_sociale ||
    record.etat_administratif !== 'A' ||
    !address?.trim() ||
    address.startsWith('[')
  ) {
    throw new Error(`Cannot confirm the registered office for SIREN ${siren}`);
  }
  return { siren, name: record.nom_raison_sociale, address };
}

const frenchRegister = 'https://recherche-entreprises.api.gouv.fr';

async function governmentApi(url) {
  const { origin, pathname, searchParams } = new URL(url);
  if (origin === frenchRegister) {
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) {
      throw new Error(`French register returned HTTP ${response.status}`);
    }
    return registeredOffice(await response.json(), searchParams.get('q'));
  }
  if (url === 'https://laws.e-gov.go.jp/law/325AC0000000147') {
    const law = await fetch(
      'https://laws.e-gov.go.jp/api/2/law_data/325AC0000000147',
      {
        signal: AbortSignal.timeout(15000),
      }
    );
    if (law.ok) {
      const record = await law.json();
      if (
        record.law_info?.law_id === '325AC0000000147' &&
        record.revision_info?.law_title === '国籍法'
      ) {
        return record.law_full_text;
      }
    }
    return null;
  }
  if (origin !== 'https://www.gov.uk') {
    return null;
  }
  const response = await fetch(`${origin}/api/content${pathname}`, {
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    return null;
  }
  const page = await response.json();
  if (!page.details?.body && !page.details?.parts) {
    return null;
  }
  return page.details;
}

async function pageText(browser, url) {
  const extract = () => {
    // Restrict the commercial guide digest to the chapter and its edition.
    const chapter = document.querySelector('.ita-knowledge-product__body');
    if (chapter) {
      const date = document
        .querySelector('.ita-knowledge-product__published time')
        ?.getAttribute('datetime')
        ?.slice(0, 10);
      return date && chapter.innerText ? `${date} ${chapter.innerText}` : '';
    }
    const root = document.querySelector('main') ?? document.body;
    // Some registries (e.g. PRH Finland) hide the server-rendered article
    // until client code runs. Read the actual prose without enabling scripts.
    const text =
      root.innerText ||
      Array.from(
        root.querySelectorAll('h1,h2,p,li'),
        (item) => item.textContent
      ).join(' ');
    return text.slice(0, 200000);
  };
  try {
    const text = await visit(browser, url, extract);
    if (!text || text.length < 100) {
      throw new Error('Empty document');
    }
    return text;
  } catch (error) {
    if (process.env.GUIDE_DEBUG === '1') {
      console.error(
        `Browser check failed for ${url} before HTTPS replay: ${error.name} ${error.message.split('\n')[0].slice(0, 160)}`
      );
    }
    // A browser navigation may fail on a transient HTTP error. Replay one
    // HTTPS response in the same scriptless browser. A redirect to another
    // source still needs review, even when the new page returns 200.
    const response = await fetch(url, {
      redirect: 'error',
      headers: {
        'User-Agent':
          'InternationalBusinessGuide/1.0 (+https://github.com/konard/international-business-guide)',
      },
      signal: AbortSignal.timeout(15000),
    });
    if (
      !response.ok ||
      !response.headers.get('content-type')?.includes('text/html')
    ) {
      throw new Error(
        `Expected an HTML document, got HTTP ${response.status}`,
        { cause: error }
      );
    }
    return visit(browser, url, extract, await response.text());
  }
}

// The World Bank handbook can take longer than a page request while
// continuously receiving data. Bound both idle time and total transfer time.
export async function pdfDigest(url, request = fetch) {
  const idle = new AbortController();
  const timer = setTimeout(
    () => idle.abort(new Error('PDF download stalled')),
    20000
  );
  const signal = AbortSignal.any([idle.signal, AbortSignal.timeout(120000)]);
  try {
    const response = await request(url, { signal });
    if (
      !response.ok ||
      !response.headers.get('content-type')?.includes('application/pdf')
    ) {
      throw new Error('PDF unavailable');
    }
    const hash = createHash('sha256');
    let size = 0;
    for await (const chunk of response.body) {
      if (chunk.length) {
        timer.refresh();
        size += chunk.length;
        hash.update(chunk);
      }
    }
    if (!size) {
      throw new Error('Empty PDF');
    }
    return hash.digest('hex');
  } finally {
    clearTimeout(timer);
  }
}

export async function auditPage(browser, url) {
  // A missing register record must never fall back to an HTML check.
  const register = new URL(url).origin === frenchRegister;
  const api = register
    ? await governmentApi(url)
    : await governmentApi(url).catch(() => null);
  if (url.endsWith('.pdf')) {
    const digest = await pdfDigest(url);
    return { method: 'PDF', digest, checkedAt: new Date().toISOString() };
  }
  const text = api ? JSON.stringify(api) : await pageText(browser, url);
  if (
    !text ||
    (!register && text.length < 100) ||
    /just a moment|checking your browser|access denied|verify you are human/i.test(
      text.slice(0, 500)
    )
  ) {
    throw new Error('Unavailable source text');
  }
  const digest = createHash('sha256')
    .update(text.replace(/\s+/g, ' '))
    .digest('hex');
  return {
    ...(url === registration && api
      ? { fee: incorporationFee(api.parts) }
      : {}),
    method: api ? 'API' : 'DOM',
    digest,
    checkedAt: new Date().toISOString(),
  };
}

export async function audit(
  guide,
  browser,
  read = auditPage,
  report = console.warn
) {
  const observations = {};
  const check = async (url) => {
    try {
      const check = await read(browser, url);
      const previous = guide.checks[url];
      if (previous?.digest && previous.digest !== check.digest) {
        check.changed = true;
      }
      observations[url] = check;
    } catch (error) {
      report(
        `Could not check ${url} (${error.name}: ${error.message.split('\n')[0].slice(0, 160)})`
      );
      observations[url] = {
        unavailable: true,
        checkedAt: new Date().toISOString(),
      };
    }
  };
  const urls = reviewSources(guide);
  for (let i = 0; i < urls.length; i += 2) {
    await Promise.all(urls.slice(i, i + 2).map(check));
    if (i % 50 === 0) {
      console.log(`Checking sources ${i + 1} of ${urls.length}`);
    }
  }
  return observations;
}

function validateObservation(url, row, previous) {
  const missing = row.unavailable === true;
  const expectedChange = !missing && !!previous && previous !== row.digest;
  if (
    !Number.isFinite(Date.parse(row.checkedAt)) ||
    (row.changed ?? false) !== expectedChange ||
    (missing ? row.digest !== undefined : !/^[a-f0-9]{64}$/.test(row.digest))
  ) {
    throw new Error(`Invalid source observation for ${url}`);
  }
}

export function reviewSummary(guide, checks, retained) {
  const urls = reviewSources(guide);
  if (
    Object.keys(checks).length !== urls.length ||
    urls.some((url) => !checks[url])
  ) {
    throw new Error('Incomplete curated source review');
  }
  let unavailable = 0;
  let changed = 0;
  for (const url of urls) {
    const row = checks[url];
    validateObservation(url, row, guide.checks[url]?.digest);
    if (row.unavailable) {
      unavailable++;
    }
    if (row.changed) {
      changed++;
    }
  }
  if (unavailable === urls.length) {
    throw new Error('No curated source could be checked');
  }
  return `Curated sources checked: ${urls.length - unavailable} of ${urls.length}, ${unavailable} unavailable, ${changed} changed. Citizenship records: ${guide.citizenship.length} ${retained ? 'retained with original dates' : 'refreshed'}.`;
}

// Only structured inputs replace the corresponding data. A successful page
// retrieval is never evidence that a reviewed legal interpretation is current.
export async function refresh() {
  const guide = validate(await snapshot());
  guide.rates = await collectRates();
  guide.portals = await collectPortals();
  guide.schengen = await collectSchengen();
  guide.world = await collectWorld();
  guide.entry = await collectEntry(guide.world);
  guide.travel = await collectTravel();
  guide.visas = await collectVisas(guide.world, guide.visas);
  const baseline = guide.citizenship;
  guide.citizenship = await collectCitizenship(baseline);
  validate(guide);
  const checks = await withBrowser((browser) => audit(guide, browser));
  // An initial refusal returns the original reviewed array unchanged.
  const summary = reviewSummary(guide, checks, guide.citizenship === baseline);
  await writeFile('source-checks.lino', documentText(checks));
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(
      process.env.GITHUB_STEP_SUMMARY,
      `### Guide refresh\n\n${summary}\n`
    );
  }
  guide.checks = checks;
  const charge = checks[registration];
  if (charge?.fee) {
    const company = guide.profiles.GB.entities.find(
      ({ type }) => type === 'company'
    );
    company.fee = charge.fee;
    company.feeCollectedAt = charge.checkedAt;
  }
  await build(guide);
}

if (import.meta.main) {
  await refresh();
}
