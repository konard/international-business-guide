import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';

// This is a dated expert survey, never a current filing rule or quote.
// Verify the exact archive before decompressing or interpreting column IDs.
const url =
  'https://www.worldbank.org/content/dam/sites/b-ready/documents/excel/B-READY_ALL_DATA_2025.zip';
const digest =
  '59a8a83b5d91faf7f8d0ecd979b49ab44477b8db3b5f4849e93ca1217a95d109';
const aliases = {
  'Korea, Rep.': 'KR',
  'Bosnia and Herzegovina': 'BA',
  'Gambia, The': 'GM',
  'Viet Nam': 'VN',
  'Taiwan, China': 'TW',
  'Cabo Verde': 'CV',
  "Côte d'Ivoire": 'CI',
  'Congo, Dem. Rep.': 'CD',
  'Congo, Rep.': 'CG',
  'Trinidad and Tobago': 'TT',
  'Slovak Republic': 'SK',
  'Lao PDR': 'LA',
  'Kyrgyz Republic': 'KG',
  'Hong Kong SAR, China': 'HK',
  'West Bank and Gaza': 'PS',
};
const fields = {
  BE_1_4_1: 'standard',
  BE_1_4_2: 'universal',
  BE_3_2_2: 'online',
  BE_3_2_5: 'payment',
  BE_3_2_6: 'certificate',
  BE_4_3_1: 'signature',
  BE_5_1_1_1: 'documentList',
  BE_5_1_1_2: 'feeList',
  BE_5_2_1: 'recordSearch',
  BE_5_2_2_8: 'addressSearch',
  BE_1_1_1: 'nameApproval',
  BE_1_1_3: 'identity',
  BE_1_1_4: 'shareholders',
  BE_1_2_1: 'ownership',
  BE_1_2_3: 'ownerDeadline',
  BE_1_3_4: 'ownerUpdates',
  BE_1_1_5: 'accounts',
  BE_1_4_3: 'directUpdates',
  BE_2_1_1: 'domesticCapital',
  BE_2_2_1: 'foreignCapital',
  BE_2_2_2_9: 'partner',
  BE_2_2_2_3: 'screening',
  BE_2_2_2_1: 'shareLimit',
  BE_2_2_2_4: 'investment',
  BE_2_2_2_5: 'managers',
  BE_2_2_2_6: 'board',
  BE_2_2_2_7: 'hiring',
  BE_2_2_2_8: 'staff',
  BE_2_2_3: 'sector',
  BE_6_4_1: 'domesticDays',
  BE_7_4_1: 'foreignDays',
};

function member(archive, name) {
  return unzipSync(archive, { filter: (entry) => entry.name === name })[name];
}

function answer(key, value) {
  if (key.endsWith('Days')) {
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
  const { default: world } = await import('../site/data/world.json', {
    with: { type: 'json' },
  });
  const data = await collectEntry(world);
  await writeFile('site/data/entry.json', `${JSON.stringify(data, null, 2)}\n`);
}
