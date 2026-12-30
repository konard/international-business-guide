import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readData, writeData } from './guide-data.mjs';
import { strFromU8, unzipSync } from 'fflate';

// This is a dated expert survey, never a current filing rule or quote.
// Verify the exact archive before decompressing or interpreting column IDs.
const url =
  'https://www.worldbank.org/content/dam/sites/b-ready/documents/excel/B-READY_ALL_DATA_2025.zip';
const digest =
  '59a8a83b5d91faf7f8d0ecd979b49ab44477b8db3b5f4849e93ca1217a95d109';
const { aliases, fields } = await readData('survey');

function member(archive, name) {
  return unzipSync(archive, { filter: (entry) => entry.name === name })[name];
}

function answer(key, value) {
  if (key.endsWith('Days') || key.endsWith('Cost')) {
    assert.ok(Number.isFinite(Number(value)) && Number(value) >= 0, value);
    return Number(value);
  }
  // Omit split responses, including questions skipped by half of the panel.
  assert.match(
    value,
    /^(?:Skip Logic|(?:Yes|No|Even Split)(?:; 50% Skip Logic)?)$/
  );
  return ['Yes', 'No'].includes(value) ? value === 'Yes' : null;
}

export function entrySurvey(archive, world) {
  assert.equal(
    createHash('sha256').update(archive).digest('hex'),
    digest,
    'Review new B-READY archive and variable definitions'
  );
  const book = member(archive, '02_B-READY-2025-EconomyAnswer.xlsx');
  const strings = strFromU8(member(book, 'xl/sharedStrings.xml'))
    .split('<si>')
    .slice(1)
    .map((item) =>
      Array.from(
        item.split('</si>')[0].matchAll(/<t(?: [^>]*)?>([^<]*)<\/t>/g),
        (match) => match[1]
      ).join('')
    );
  const sheet = strFromU8(member(book, 'xl/worksheets/sheet2.xml'));
  const names = new Map(world.map(({ code, name }) => [name, code]));
  const economies = {};
  for (const row of sheet.split('<row ').slice(2)) {
    const [country, variable, , response] = [
      ...row.matchAll(/<c ([^>]*)><v>([^<]+)<\/v>/g),
    ].map(([, attr, id]) => (attr.includes('t="s"') ? strings[id] : id));
    const key = fields[variable];
    if (key) {
      const code = aliases[country] ?? names.get(country);
      assert.ok(code, country);
      economies[code] ??= {};
      economies[code][key] = answer(key, response);
    }
  }
  assert.equal(Object.keys(economies).length, 101);
  for (const entry of Object.values(economies)) {
    assert.equal(Object.keys(entry).length, Object.keys(fields).length);
  }
  return {
    url,
    title: 'World Bank · B-READY 2025 · Business Entry (ZIP)',
    collectedAt: new Date().toISOString(),
    economies,
  };
}

export async function collectEntry(world) {
  const response = await fetch(url);
  assert.ok(response.ok, `World Bank returned ${response.status}`);
  return entrySurvey(new Uint8Array(await response.arrayBuffer()), world);
}

if (import.meta.main) {
  await writeData('entry', await collectEntry(await readData('world')));
}
