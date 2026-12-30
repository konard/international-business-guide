// Rebuild the case study directly from the same local links as the website.
import { snapshot, validate } from '../scripts/guide-build.mjs';
import { documentText } from '../scripts/guide-data.mjs';

const guide = validate(await snapshot());
const records = guide.world.map(({ name, code, authorities, forms }) => ({
  destination: name,
  code,
  detailedStructures: guide.profiles[code]?.entities.length ?? 0,
  authorities: authorities.length,
  formNames: forms.length,
  commercialGuide: guide.offices.some((row) => row.code === code),
  usBusinessTravel: guide.travel.some((row) => row.code === code),
  survey: Boolean(guide.entry.economies[code]),
  entryPage: Boolean(guide.visas[code]),
  visaReferrals: guide.visas[code]?.links.length ?? 0,
  constitutionalSummary: guide.citizenship.some((row) => row.code === code),
  offers: guide.providers.filter((row) => row.code === code).length,
}));
process.stdout.write(documentText(records));
