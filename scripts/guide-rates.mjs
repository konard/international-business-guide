import { writeFile } from 'node:fs/promises';

export const euro =
  'https://ec.europa.eu/budg/inforeuro/api/public/monthly-rates';

export function parseRates(records) {
  const rates = {};
  for (const { isoA3Code: currency, value } of records) {
    if (
      !/^[A-Z]{3}$/.test(currency) ||
      !Number.isFinite(value) ||
      value <= 0 ||
      Object.hasOwn(rates, currency)
    ) {
      throw new Error(`Invalid exchange rate for ${currency}`);
    }
    rates[currency] = value;
  }
  if (
    rates.EUR !== 1 ||
    !rates.USD ||
    !rates.GBP ||
    Object.keys(rates).length < 140
  ) {
    throw new Error('Incomplete InforEuro response');
  }
  return rates;
}

export async function collectRates() {
  const response = await fetch(euro);
  if (!response.ok) {
    throw new Error(`InforEuro returned ${response.status}`);
  }
  const rates = parseRates(await response.json());
  return { url: euro, collectedAt: new Date().toISOString(), rates };
}

if (import.meta.main) {
  await writeFile(
    'site/data/rates.json',
    `${JSON.stringify(await collectRates(), null, 2)}\n`
  );
}
