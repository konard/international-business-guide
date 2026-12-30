import { readData } from './guide-data.mjs';

// Use only reviewed destination codes. Enumerating all letter pairs can map
// France to FX and Russia to SU in Bun (oven-sh/bun#51539). A new publisher
// name must be reconciled before it can change a visitor's passport advice.
export const { aliases, commercialMarkets, migrationRoutes, portalCodes } =
  await readData('identifiers');
export const countryCodes = new Map([
  ...(await readData('world')).map(({ name, code }) => [name, code]),
  ...Object.entries(aliases),
]);
