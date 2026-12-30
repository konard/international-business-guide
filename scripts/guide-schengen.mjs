/* global document */
import { createHash } from 'node:crypto';
import { collectLinks, visit, withBrowser } from './guide-browser.mjs';
import { countryCodes } from './guide-countries.mjs';
import { readData, writeData } from './guide-data.mjs';

// The Commission's visa policy links to this consolidation. Check the
// edition and its footnotes together before interpreting a new version.
const edition = '02018R1806-20251230';
const url = `https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A${edition}`;
const digest =
  'd903ae2efaada70c04a70f353a43e5827258d5facf98622627cfeb9e1b87a9ee';

function annexes() {
  const rows = (selector) =>
    Array.from(document.querySelectorAll(selector), (row) => ({
      name: row.textContent.split('(')[0].trim(),
      notes: Array.from(row.querySelectorAll('a[href^="#E"]'), (anchor) =>
        Number(anchor.textContent.match(/\d+/)?.[0])
      ),
    }));
  return {
    required: rows('#anx_I p.norm, #anx_I .grid-list-column-2 .list'),
    exempt: rows('#anx_II p.norm'),
  };
}

export function annexRules({ required, exempt }) {
  const rules = {};
  for (const { name } of required) {
    rules[countryCodes.get(name)] = 'annexI';
  }
  for (const { name, notes } of exempt) {
    // Part 3 concerns British status categories, not separate nationalities.
    if (name.startsWith('British ')) {
      continue;
    }
    const code = countryCodes.get(name);
    const has = (...numbers) => numbers.some((n) => notes.includes(n));
    const condition = has(6, 8, 9, 10, 12, 13, 19)
      ? 'biometric'
      : has(7, 11)
        ? 'agreement'
        : has(14, 15)
          ? 'regional'
          : has(17)
            ? 'identityNumber'
            : 'annexII';
    rules[code] = condition;
  }
  const codes = Object.keys(rules);
  if (codes.length !== 168 || codes.some((code) => !/^[A-Z]{2}$/.test(code))) {
    throw new Error('Review EU visa annex country names and coverage');
  }
  return rules;
}

export async function collectSchengen() {
  const response = await fetch(
    `https://publications.europa.eu/resource/celex/${edition}.ENG`,
    { headers: { Accept: 'application/xhtml+xml' } }
  );
  if (!response.ok) {
    throw new Error(`EU Publications Office returned ${response.status}`);
  }
  const body = await response.text();
  if (createHash('sha256').update(body).digest('hex') !== digest) {
    throw new Error(
      'Review EU Regulation 2018/1806 and its passport conditions'
    );
  }
  const policy = (await readData('references')).policy;
  if (!(await collectLinks(policy.url)).some((link) => link === url)) {
    throw new Error(
      'Review the visa regulation linked by the European Commission'
    );
  }
  const rows = await withBrowser((browser) =>
    visit(browser, url, annexes, body)
  );
  return {
    title: 'EU 2018/1806 · Annex I & II · 30 Dec 2025',
    url,
    collectedAt: new Date().toISOString(),
    rules: annexRules(rows),
  };
}

if (import.meta.main) {
  await writeData('schengen', await collectSchengen());
}
