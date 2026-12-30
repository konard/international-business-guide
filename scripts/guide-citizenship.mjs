import { createHash } from 'node:crypto';
/* global document */
import { parseLinks, visit, withBrowser } from './guide-browser.mjs';
import { writeFile } from 'node:fs/promises';

const citizenship =
  'https://constitutions.unwomen.org/en/search?f%5B0%5D=provisioncategory%3A677';
function extractPage() {
  const anchors = document.querySelectorAll(
    'a[data-drupal-facet-item-id^="unstatscountry-"]'
  );
  return {
    facets: [...anchors].map((link) => ({
      name: link.querySelector('.facet-item__value').textContent.trim(),
      url: link.href,
      count: Number(link.dataset.drupalFacetItemCount),
    })),
    next: document.querySelector('a[rel="next"].page-link')?.href,
    records: [...document.querySelectorAll('.provision-block')].map(
      (block) => ({
        category: block.querySelector('.category').textContent.trim(),
        name: block.querySelector('.language-country').textContent.trim(),
        text: block
          .querySelector('.language-English .field--name-field-provision-text')
          ?.innerText.replace(/\s+/g, ' ')
          .trim(),
      })
    ),
  };
}

// The UN Women search index delivers server-rendered pages via HTTPS.
// Parse the retrieved document at its original address with scripts and
// subresources disabled, preserving all relative facet and paging links.
async function readPage(browser, url) {
  const response = await fetch(url, { redirect: 'error' });
  if (!response.ok) {
    throw new Error(`UN Women returned ${response.status} at ${url}`);
  }
  return visit(browser, url, extractPage, await response.text());
}

async function collectPages(browser) {
  const pages = [];
  let url = citizenship;
  while (url) {
    const page = await readPage(browser, url);
    if (
      !page.records.length ||
      page.records.some((r) => r.category !== 'Citizenship and Nationality')
    ) {
      throw new Error(`Unexpected UN Women response at ${url}`);
    }
    const collectedAt = new Date().toISOString();
    pages.push({ ...page, collectedAt });
    if (page.next && page.next !== `${citizenship}&page=${pages.length}`) {
      throw new Error(`Unexpected UN Women next page ${page.next}`);
    }
    url = page.next;
  }
  return pages;
}

// Constitutional excerpts can predate later legislation. The following notes
// identify routes to research. They are reviewed against the exact English
// source excerpts and cannot be republished on an unreviewed text change.
const countries = {
  DZ: {
    name: 'Algeria',
    digest: '1a6c0ec83deca794e7ad80ddb79b2601d078ce795d495ca0d1093806fa09a612',
    detail:
      'Article 36 assigns acquisition, retention and loss of nationality to statute. Article 139 gives Parliament responsibility for basic nationality law.',
  },
  AO: {
    name: 'Angola',
    digest: '35e7a4706d66603ac5410d5e17ef663abf9eeea97480ed4f09d9090cc20d66bb',
    detail:
      'Article 9 recognises children of an Angolan mother or father as citizens by origin even when born abroad. Article 164 covers laws on later acquisition.',
  },
  BJ: {
    name: 'Benin',
    digest: '316bba9eea92224c8831df8f81c023eba9cd6fdfe24ddec924e4d975fdfb0f38',
    detail:
      'Article 98 assigns nationality rules to legislation. Consult the nationality statute for acquisition conditions and procedure.',
  },
  BF: {
    name: 'Burkina Faso',
    digest: '78d1dc8f637b3f3dc2e8bef594176eafb03c7fc9a98a0c4f70bd4cf6653c032b',
    detail:
      'Article 101 assigns nationality rules to legislation. Consult the nationality statute for acquisition conditions and procedure.',
  },
  BI: {
    name: 'Burundi',
    digest: 'f2376c5bf123b8c015e06dd8aaf8ea5407b8f5a92f26a825744fcadb9d4d2fea',
    detail:
      'Article 12 leaves acquisition to legislation and gives children equal nationality rights through either Burundian parent.',
  },
  CV: {
    name: 'Cabo Verde',
    digest: '7dec01b6781f0147e335699c91dfcc7c39626b547ddfa238d2b22986bf7065e9',
    detail:
      'Article 5 recognises nationality through legislation or international convention and allows the state to conclude dual-nationality treaties.',
  },
  CM: {
    name: 'Cameroon',
    digest: 'abd73cdce660478d59a30a6febcb4a1cde65160cbc76eac46e602b2b866a6db6',
    detail:
      'Article 26 assigns nationality rules to legislation. Consult the nationality statute for acquisition conditions and procedure.',
  },
  CF: {
    name: 'Central African Republic',
    digest: 'c393093341f0bed0fa9ff32cf09d72c59b94fd09fcf2f98afdce9628eb7d37ee',
    detail:
      'Article 80 assigns nationality rules to legislation. Consult the nationality statute for acquisition conditions and procedure.',
  },
  TD: {
    name: 'Chad',
    digest: '21f0640d2e61b19377a811b926563d07aa5bcbeae972a39d56fe8343d0883abe',
    detail:
      'Article 11 assigns the conditions for acquiring and losing nationality to legislation. Check the nationality law for the applicable route.',
  },
  KM: {
    name: 'Comoros',
    digest: 'e511f65702ee45319e62da0fc4dbd708acad741e4e6918c057641715fbb87961',
    detail:
      'Article 5 recognises citizenship under domestic law or international conventions. Article 89 addresses nationality legislation.',
  },
  CG: {
    name: 'Congo',
    digest: '14a4b2c5d8d7e2a404e8146c4ec0d4abce81223b86f6adde05d93b2b6b069b4f',
    detail:
      'Article 19 recognises the right to change nationality or acquire a second nationality. Article 125 leaves nationality rules to legislation.',
  },
  CD: {
    name: 'Congo, Democratic Republic of the',
    digest: 'a825a3f4fe7929cfb7930c8f54faef2070eca3d6eea20d6092866268262f2db6',
    detail:
      'Article 10 distinguishes nationality of origin from individual acquisition and states that Congolese nationality cannot be held alongside another.',
  },
  CI: {
    name: 'Côte d’Ivoire',
    digest: '7325733227c98c546569d98fc6384717241b393ecab42e218b2e3be6eaa41ef8',
    detail:
      'Article 101 assigns nationality rules to legislation. Consult the nationality statute for acquisition conditions and procedure.',
  },
  DJ: {
    name: 'Djibouti',
    digest: 'fab19ae72aa03111b3b1cf68138d27d47e8f602fef9a0b32097958c6960817fb',
    detail:
      'Article 56 assigns nationality rules to legislation. Consult the nationality statute for acquisition conditions and procedure.',
  },
  EG: {
    name: 'Egypt',
    digest: 'ecf7d5034ffc44d39412296ad43ae38db17ff41202e4169cd3fcd4f645fc5c3c',
    detail:
      'Article 6 recognises a right to nationality through either Egyptian parent and provides for official documentation. Check the statutory requirements for other routes.',
  },
  GQ: {
    name: 'Equatorial Guinea',
    digest: '4c31fd93e916266e80b97ced5471db0d08df23639a6fc0454a376387a1d27f28',
    detail:
      'Articles 12 and 69 assign nationality rules to legislation. Consult the nationality statute for acquisition conditions and procedure.',
  },
  ER: {
    name: 'Eritrea',
    digest: '138684bec1e92e40900bf6c8819c7dcca0f4c40bd47c2017b0a4728ea1c311e9',
    detail:
      'Article 3 recognises birth citizenship through either Eritrean parent and directs foreign applicants to legislation for acquisition requirements.',
  },
  SZ: {
    name: 'Eswatini',
    digest: '234e1ca310a6a2463e58b5d9c52c6c52835891a2b9e6e8e3fdccf9c08e49bcc0',
    detail:
      'Section 45 covers registration through the Board. Section 44 addresses citizenship through marriage and section 49 addresses loss in certain marriage cases.',
  },
  ET: {
    name: 'Ethiopia',
    digest: '8b57a8049fd2dd56a61cc45ebe8bfec37513d253c558a6183e19dfb2aeb093b4',
    detail:
      'Article 6 covers descent through either parent and acquisition by foreign nationals under law. Article 33 protects nationality on marriage to a foreigner.',
  },
  GA: {
    name: 'Gabon',
    digest: '5a62a1ca751212f40041fe52226525038af14ae1a6751e080d7016ca0e50597e',
    detail:
      'Article 47 assigns nationality rules to legislation. Consult the nationality statute for acquisition conditions and procedure.',
  },
  GM: {
    name: 'Gambia',
    digest: 'c1e76cefae698a69841639697e14612f7c510db3324af03c126b8e86f7eb2e76',
    detail:
      'Section 12 describes 15 continuous years of ordinary residence, self-support, renunciation and an oath among the conditions. Section 11 covers spouses.',
  },
  GH: {
    name: 'Ghana',
    digest: '1ed596a4b73901d5a3745432128919f5f9cadc16d417eead921d6a646d9ba433',
    detail:
      'Article 7 allows spouses of Ghanaian citizens to apply for registration. Article 8 permits citizens to hold an additional nationality.',
  },
  GN: {
    name: 'Guinea',
    digest: 'b9695ed81515fed65e0d1ca218c00f801940d3c9389a1b17d65bd0920e539ca9',
    detail:
      'Article 72 assigns nationality rules to legislation. Consult the nationality statute for acquisition conditions and procedure.',
  },
  GW: {
    name: 'Guinea-Bissau',
    digest: 'cd9f705a6e101e392cba7fea2ab852b0500a197d0c4fc75c7544d397555290d5',
    detail:
      'Article 86 gives the National Popular Assembly exclusive authority to legislate on nationality. Check its nationality laws for acquisition conditions.',
  },
  KE: {
    name: 'Kenya',
    digest: '001724675dffaffed7128ac57fb1dc24f2ac52753101255b78f5d76fba348d28',
    detail:
      'Article 15 distinguishes seven continuous years of lawful residence plus statutory conditions from a separate registration route after seven years of marriage to a citizen.',
  },
  LS: {
    name: 'Lesotho',
    digest: '20cef9e55bcdf46edc8089da9eedb7c0e2efcd60c842edb92f3789aae04816f4',
    detail:
      'Section 40 describes registration through marriage with an application and oath of allegiance. Article 41 addresses holding another citizenship.',
  },
  LR: {
    name: 'Liberia',
    digest: '9f086afb9aaf321b9a4ae2234c928c0c0a1f60d69206720b9dec0d81c515d2fa',
    detail:
      'Article 34 assigns citizenship, naturalisation and residence legislation to the legislature. Check current rules alongside the descent provisions of article 28.',
  },
  MG: {
    name: 'Madagascar',
    digest: '1b5ad9d97f0a3f440b633319426503cbc57fc786c0be8e9f160e1b64af49a9c1',
    detail:
      'Article 95 assigns nationality rules to legislation. Consult the nationality statute for acquisition conditions and procedure.',
  },
  MW: {
    name: 'Malawi',
    digest: '4cb5efc8306a71a138585a0e6a20ea20d74ac19268af3c80080eb578fc38c88b',
    detail:
      'Section 47 allows Parliament to legislate on acquisition of citizenship. Check the citizenship law for an application route.',
  },
  ML: {
    name: 'Mali',
    digest: 'f454e1ac3b66f042a49ed0f6a14985f6512648d493c9d6dd44efe84b6dfa9cb8',
    detail:
      'Article 70 assigns nationality rules to legislation. Consult the nationality statute for acquisition conditions and procedure.',
  },
  MR: {
    name: 'Mauritania',
    digest: '1c5c58791d96cd08670abd974f2df8ed25a1b7e4f675f5aae2cfde8066deac9b',
    detail:
      'Article 57 assigns nationality rules to legislation. Consult the nationality statute for acquisition conditions and procedure.',
  },
  MU: {
    name: 'Mauritius',
    digest: '645b9385eec505cd64fe60e556792ae4f715bc1ce67fd7a965620b71e948c461',
    detail:
      'Section 24 covers registration for people married to citizens. Section 26 authorises Parliament to legislate on other acquisition routes.',
  },
  MA: {
    name: 'Morocco',
    digest: 'a3841ee4b9e8e3e7fab31a256ed4dbae54c8ab947f3c4841cc53619f6666e2d0',
    detail:
      'Article 71 assigns nationality rules to legislation. Consult the nationality statute for acquisition conditions and procedure.',
  },
  MZ: {
    name: 'Mozambique',
    digest: '5adc34cc44b6112d65ca25037c134eb1912a5422eab014a55259f1e510e09d02',
    detail:
      'Article 27 refers to naturalisation of foreigners. The excerpt omits the eligibility conditions, so check implementing legislation.',
  },
  NA: {
    name: 'Namibia',
    digest: 'e44ee16f91f92a599bed15013ef1a1ea644ef8b8eef72f37f85b77f1a333220a',
    detail:
      'Article 4 distinguishes naturalisation from citizenship by marriage. The marriage provision includes at least ten years of ordinary residence as a spouse and an application.',
  },
  NE: {
    name: 'Niger',
    digest: '20aab4d7a51e04b44ae81219e758b4f0614489ab36f17d5fd82b8256e0ec0c02',
    detail:
      'Article 99 assigns nationality rules to legislation. Consult the nationality statute for acquisition conditions and procedure.',
  },
  NG: {
    name: 'Nigeria',
    digest: 'f173929d7f9875bc870d416ac0ea0857d956f591bf34bb84fe6999c1c2ea77af',
    detail:
      'Section 26 lists good character, an intention to settle in Nigeria and an oath of allegiance for qualifying registration applicants. Section 32 addresses residence for foreign spouses.',
  },
  RW: {
    name: 'Rwanda',
    digest: '957e243cbe05a3abf8761ba5448c1e354955781280df4fdcc84c48522244104a',
    detail:
      'Article 25 permits dual nationality. Check the current nationality law for requirements to acquire citizenship.',
  },
  ST: {
    name: 'Sao Tome and Principe',
    digest: 'b6c4da3cb1ff2b3562a05d99e76803b3e9c9fe087e4bf96ec3a93c8fd0a94887',
    detail:
      'Article 3 identifies descent through either parent and provides for keeping original nationality when acquiring another.',
  },
  SN: {
    name: 'Senegal',
    digest: '3bcfc878864eedcf7e988846b823abced8a62fed7b88bdf3a6a5c682ba88e280',
    detail:
      'Article 67 assigns nationality rules to legislation. Consult the nationality statute for acquisition conditions and procedure.',
  },
  SC: {
    name: 'Seychelles',
    digest: '576d2f075352670a0e05f1c34e6f879452a215b786b9bb089427454618032f99',
    detail:
      'Article 12 describes eligibility for naturalisation through marriage to a person who is or becomes a citizen, subject to legislation.',
  },
  SO: {
    name: 'Somalia',
    digest: 'bdf964942df08c67efecad94b332864ee0d76ac5541ef2ab32c1c31e278e65f5',
    detail:
      'Article 8 directs the federal legislature to set conditions for obtaining, suspending or losing citizenship in a separate law.',
  },
  ZA: {
    name: 'South Africa',
    digest: 'e006d0f2724b16315cf73a3473c4fd370e35e05c3ac094f3ee4fe895fa7fcc12',
    detail:
      'Section 3 assigns acquisition, loss and restoration of citizenship to national legislation. Check the citizenship law for eligibility.',
  },
  SS: {
    name: 'South Sudan',
    digest: 'f38ceee8e1f06db8f0328f9db17dbe6928b99ee8b21bc0a0137c094da6b3bcc0',
    detail:
      'Article 45 recognises a right to citizenship for people born to a South Sudanese mother or father.',
  },
  SD: {
    name: 'Sudan',
    digest: '2d0cd136c0444d8b134e341c214a8b544b13274d2d79a7ab0d6bcafd2707cfe6',
    detail:
      'Article 44 recognises nationality through either Sudanese parent and refers citizenship matters to legislation. Check which constitutional provisions remain in force.',
  },
  TZ: {
    name: 'Tanzania, United Republic of',
    digest: '97e03c0c4db8791a8c2c220da3782d1b5bc23664c13656050e5237d2b002f5ed',
    detail:
      'The First Schedule lists citizenship among matters handled at Union level. Check the national citizenship law for the application route.',
  },
  TG: {
    name: 'Togo',
    digest: '5f49a23f0f7f181168590bad44ee5b0c0a11d61f7fa09fa8fa9f87386ee4e0ea',
    detail:
      'Article 32 recognises children of either Togolese parent as nationals and leaves other acquisition routes to legislation.',
  },
  TN: {
    name: 'Tunisia',
    digest: '1783ee9e312fe6aa68a6bd8b47b6bbdfc867252611392e53db58579846a7cb52',
    detail:
      'Article 31 protects citizens against deprivation of Tunisian nationality. Consult current nationality legislation for acquisition criteria.',
  },
  UG: {
    name: 'Uganda',
    digest: 'db89fcb89eaae9fc02eb7b4b84a6c55418571a6b96d6cafa1721f028866d9f25',
    detail:
      'Article 12 describes ten years of residence following lawful voluntary migration or three years of marriage to a citizen. Parliament can set different periods.',
  },
  ZM: {
    name: 'Zambia',
    digest: '5c925c089e911a58632d3c95490c9f65168ccb69a1d78d6b81fd8c2d1cc98a9e',
    detail:
      'Article 37 describes adult registration after at least ten continuous years of ordinary residence immediately before applying. Birth or ancestry can allow a shorter route.',
  },
  ZW: {
    name: 'Zimbabwe',
    digest: '0c43b28c4865793b477c2a440ae9652ec2044778d4053151ebcd23a156ad25ab',
    detail:
      'Section 38 describes registration after ten years of continuous lawful residence or five years of marriage to a citizen, subject to statutory conditions.',
  },
  AG: {
    name: 'Antigua and Barbuda',
    digest: '6c80873ea12b2aada036539c0144e097fab5ce32dae93a9569499c737e63a343',
    detail:
      'Section 114 covers registration for domiciled Commonwealth citizens with at least seven years of lawful ordinary residence immediately before application.',
  },
  AR: {
    name: 'Argentina',
    digest: '51cd4194ba3bbf2f5ee308e7d68c69e40982b9802dd6dcea6a097a52946e73dc',
    detail:
      'Section 75 gives Congress power to enact nationwide naturalisation and nationality laws. Look to federal legislation for application conditions.',
  },
  BS: {
    name: 'Bahamas',
    digest: 'b588af208c7f22c26b8bd4f63a0d55ef327432301ef45e5c7bf81db5601781ed',
    detail:
      'Article 7 describes a registration window starting at age 18 for certain people born in The Bahamas to non-citizen parents. Article 13 covers further routes by statute.',
  },
  BB: {
    name: 'Barbados',
    digest: '4ac0f324c764d858e14b44ac58975e3e19b803c1477c26c4a87e4b3c16596fa4',
    detail:
      'Section 3A describes registration after ten years of ordinary residence immediately before applying. It allows a longer prescribed period and lists a separate marriage route.',
  },
  BZ: {
    name: 'Belize',
    digest: '320a90bc1b9933a160b014649e75633a6c87df6d50b1a18d81283ba3893db897',
    detail:
      'Section 26 covers registration by marriage to a citizen or five continuous years of residence immediately before application. Legislation sets further conditions.',
  },
  BO: {
    name: 'Bolivia, Plurinational State of',
    digest: '9cd1daf124730e8f3ad69d4f70e17e1f6327720ccb2d13e6007b9699422140ac',
    detail:
      'Article 142 describes more than three uninterrupted years of lawful residence. It reduces the period to two years for specified family ties, including a Bolivian spouse or child.',
  },
  BR: {
    name: 'Brazil',
    digest: '4930e9cf05795f07259cfa445ef4b097d7e50de80c0f85c6dbd0a04660e25e33',
    detail:
      'Article 12 describes a route for applicants of any nationality after more than 15 uninterrupted years of residence without criminal conviction. It also provides for applicants from Portuguese-speaking countries.',
  },
  CA: {
    name: 'Canada',
    digest: '09f7c3b457f010ad8fab902dce62056a1ae15c2a81420d3b98b7aeb039e61d4d',
    detail:
      'Section 91 of the Constitution Act 1867 gives the federal legislature power over naturalisation. Check federal citizenship legislation for application criteria.',
  },
  CL: {
    name: 'Chile',
    digest: '2aebb3a9e080f2b5dc83ff6ec11e99ff04a22f7fa31f826fea00a49cfd138942',
    detail:
      'Article 10 covers a nationalisation certificate obtained under legislation and a separate special grant of naturalisation.',
  },
  CO: {
    name: 'Colombia',
    digest: '89edd65234e845d1355fa9ee2c8a5ea513748c5b643ccf90842c105487e67fbf',
    detail:
      'Article 96 describes acquiring nationality by applying for and obtaining a naturalisation certificate. It also addresses consular registration for births abroad.',
  },
  CR: {
    name: 'Costa Rica',
    digest: '6c302bcdedbec779b8d2884dffd9af81cff0da170a18485a2fc4ddfcdf4825e3',
    detail:
      'Article 14 distinguishes five years of official residence for specified nationalities by birth from seven for other applicants. It also covers marriage.',
  },
  CU: {
    name: 'Cuba',
    digest: '99889a9b62affb46f031ca594fbb3f5fbb5069affc0b9c1212cbbc1c167a78f5',
    detail:
      'Article 33 distinguishes citizenship by birth from naturalisation. Check current implementing law for application requirements.',
  },
  DM: {
    name: 'Dominica',
    digest: '513340f9136b4ad97dd489085b688e74d80a2c886ac3c1f4866edfb4007e9f78',
    detail:
      'Section 100 describes registration for Commonwealth citizens ordinarily resident in Dominica for the previous seven years.',
  },
  DO: {
    name: 'Dominican Republic',
    digest: 'c901405597da090d0fc52a4e6a6d5c375e1ba4da8705c17415ae9982daedc838',
    detail:
      'Article 18 recognises children of a Dominican mother or father and addresses birth in the territory subject to exceptions.',
  },
  EC: {
    name: 'Ecuador',
    digest: '3b7e1ebda9d317fcd5d5cee2cd584b9d39f36998ede7a95c53dee810066b1a02',
    detail:
      'Article 8 includes marriage, qualifying common-law unions and adoption of minors among naturalisation routes. It does not require surrender of the original nationality.',
  },
  SV: {
    name: 'El Salvador',
    digest: '090aa10f4d31ecdd326270eefc8ad7ef067670ec4089f4af6ec2a3e8d53c6672',
    detail:
      'Article 92 includes a five-year residence route for any nationality and a two-year residence route for spouses of citizens.',
  },
  GD: {
    name: 'Grenada',
    digest: '5b870e0236940c09029720f9102b5562caff23828f3c2df312be30acb280019f',
    detail:
      'Section 98 addresses registration for current and former spouses of citizens. Section 99 authorises Parliament to provide additional routes.',
  },
  GT: {
    name: 'Guatemala',
    digest: 'f4b0f7c7bb268dd0be193ba35acd4241598b31f56f41fedfcd1caa3c2f7de207',
    detail:
      'Article 146 recognises naturalisation under legislation and extends the rights of citizens by origin subject to constitutional exceptions.',
  },
  GY: {
    name: 'Guyana',
    digest: 'b74ff74553d48219831aa5d0f2cc0f91ba695436ac063843e50d5ff26745fc6c',
    detail:
      'Article 45 describes an application and prescribed oath for registration. Article 48 authorises Parliament to legislate on additional routes.',
  },
  HT: {
    name: 'Haiti',
    digest: '2244147b2c92d472b19fee7e7cde405b19f0cbe5cc132bfef1ad6bff72724a10',
    detail:
      'Article 11-1 leaves conditions for acquiring Haitian nationality to legislation. Check the current nationality statute for the application route.',
  },
  HN: {
    name: 'Honduras',
    digest: 'fb0dad820eae2397339821debad48c54f748e0ee2790b8dff440ecd14620858d',
    detail:
      'Article 24 sets different residence periods by origin, including over three consecutive years for the general route. Check renunciation requirements and dual-nationality treaties.',
  },
  JM: {
    name: 'Jamaica',
    digest: '1caa930352a6c01dfb317124b88efdeacda016711c0ceea7cb92ae10a3edd895',
    detail:
      'Section 3 distinguishes birth, descent and registration through marriage. Section 7 addresses registration and grounds for refusal.',
  },
  MX: {
    name: 'Mexico',
    digest: '96a7e744883635840270baac235ea65137136b5cae7c573faf88ebaa92c9e37f',
    detail:
      'Article 30 covers a naturalisation certificate and a separate route for spouses of citizens domiciled in Mexico who meet statutory conditions.',
  },
  NI: {
    name: 'Nicaragua',
    digest: '55fd8095385f115f4d6e725a297de662be8a8d2da84fac9d23dd4773250af3c1',
    detail:
      'Article 19 describes an application to the competent authority and prior renunciation. Check the current text and exceptions before making any nationality decision.',
  },
  PA: {
    name: 'Panama',
    digest: 'eaffa70e48873a480a0448c24da0497608741f93e5f0ae1c8eff9ed8ac70aa43',
    detail:
      'Article 10 covers five continuous years of residence or three for specified family ties, plus renunciation, Spanish proficiency and civic knowledge. Reciprocity may apply.',
  },
  PY: {
    name: 'Paraguay',
    digest: '329aedce3af3a99c310bdf185d96e54289fd847debc029f8b2e4ce40e2b330ad',
    detail:
      'Article 148 lists adulthood, at least three years of residence, regular professional or other specified work in Paraguay and good conduct.',
  },
  PE: {
    name: 'Peru',
    digest: 'af2aad764b4f08e9588c47bdea63a396f5c1eb78bfd34c43454d54911cb1ff6a',
    detail:
      'Article 52 links acquisition by naturalisation or option to residence in Peru. It also covers registration of children born abroad.',
  },
  KN: {
    name: 'Saint Kitts and Nevis',
    digest: '822c88b10f7baf1a7802f23cb0128cf3878e4386ceded46fa538a270882d37f0',
    detail:
      'Section 92 covers registration for Commonwealth citizens ordinarily resident for the preceding 14 years and a separate path for spouses of citizens.',
  },
  LC: {
    name: 'Saint Lucia',
    digest: 'fd8387e977d1a15833b6a039eb866ea26ce4125bfb707ed6bd5746bf3863305d',
    detail:
      'Section 102 covers registration for Commonwealth citizens ordinarily resident for the preceding seven years. It also addresses marriage and adoption.',
  },
  VC: {
    name: 'Saint Vincent and the Grenadines',
    digest: '713eb74413b8bc8b5883aab10d514301f4fb2734a705a61ae49b3e9132eda81a',
    detail:
      'Section 93 includes registration for Commonwealth citizens ordinarily resident for the preceding seven years.',
  },
  SR: {
    name: 'Suriname',
    digest: 'f939fb824c04fd21aec560c3a7a15c740c086cff4c4cb021d589a0180f84336f',
    detail:
      'Article 3 assigns both naturalisation and residence status to legislation. Consult the nationality law alongside residence rules.',
  },
  TT: {
    name: 'Trinidad and Tobago',
    digest: 'f0e46b28d20099b38947d0e7fd0f6b9818841bca6faf573b78a303168d15cd18',
    detail:
      'Section 16 preserves certain historical registrations. Section 20 empowers Parliament to legislate on acquiring citizenship.',
  },
  US: {
    name: 'United States of America',
    digest: 'b83211478d4f5bbd2f3951163f48471b21201bd63c1a1c06da6f39bb774aff9c',
    detail:
      'Article I section 8 gives Congress authority over naturalisation. The Fourteenth Amendment separately addresses citizenship by birth or naturalisation.',
  },
  UY: {
    name: 'Uruguay',
    digest: 'b023550567771e4b3a5875aac8afddaa0d401e80c89f2707a0a03fdbfee9365c',
    detail:
      'Article 75 links legal citizenship to good conduct and qualifying assets or work. Habitual residence is three years with family in Uruguay or five without.',
  },
  VE: {
    name: 'Venezuela, Bolivarian Republic of',
    digest: '808ba283bec09d1f86357b3ec77cbec7a042f0eb83dd69bcc943243eb26bfbc2',
    detail:
      'Article 33 describes ten uninterrupted years of residence before application, reduced to five for specified nationalities of origin. It also covers marriage.',
  },
  AF: {
    name: 'Afghanistan',
    digest: '01ba251295c395d363876be248612ef6b85d10245b51abf04d088e4d7c61f8d2',
    detail:
      'Article 4 of the archived text assigns citizenship and asylum matters to legislation. Confirm the current governing framework before relying on this historical provision.',
  },
  AM: {
    name: 'Armenia',
    digest: '3023e95f8cd953dfe425547894f4547118cb42f6709bf934430c2ae2874ddcc3',
    detail:
      'Article 47 distinguishes birth to Armenian parents from the right to acquire citizenship through one Armenian parent.',
  },
  AZ: {
    name: 'Azerbaijan',
    digest: '5da04dc2aa3636c302e1b3f47e2eca2f77bc46bc7e4205ccb02d73a8a1d27178',
    detail:
      'Article 52 covers citizenship at birth. Check the implementing nationality law for eligibility and conditions affecting children of foreign nationals.',
  },
  BH: {
    name: 'Bahrain',
    digest: '655e344dd09fd6d0313abc254bb86cde22248e3e2b84441f77f085b8750e538e',
    detail:
      'Article 17 assigns nationality rules to legislation and limits withdrawal of nationality. Check the nationality statute for acquisition criteria.',
  },
  BD: {
    name: 'Bangladesh',
    digest: '6218295b7c939673c641b6ff2ff0bc9332478d4f571e61a8bab5d3b44f5e6640',
    detail:
      'Article 6 assigns nationality rules to legislation. Consult the nationality statute for acquisition conditions and procedure.',
  },
  BT: {
    name: 'Bhutan',
    digest: '9e3a2602b31a9f4656afb9e4974f606d49871c0debce5c7fe1d0d436db74810f',
    detail:
      'Article 6 lists at least 15 years of lawful residence and the ability to speak and write Dzongkha among the naturalisation requirements.',
  },
  BN: {
    name: 'Brunei Darussalam',
    digest: '5d0eb69ca94e427f19b911a8095a874cded07089ac97dad9a83eb843ff76631b',
    detail:
      'Section 2 defines citizenship by reference to written nationality law. Consult that law for the applicable route.',
  },
  KH: {
    name: 'Cambodia',
    digest: 'c08f85a022442c20788b572d3b659450bcec35083893bd4848dcb03aeb71912c',
    detail:
      'Article 33 directs applicants to legislation for the conditions of acquiring Khmer nationality.',
  },
  CY: {
    name: 'Cyprus',
    digest: '5146cc5e0253c90c7809517ceec4eddd44c4d5bc0bcbc561a6b7e8dc42fda749',
    detail:
      'Article 198 contains transitional rules referring to Annex D of the Treaty of Establishment pending citizenship legislation. Check the current statute.',
  },
  GE: {
    name: 'Georgia',
    digest: '4bb9868ab911d685a404b39ada68c0f8f4738a32279ebd5c0f2a3118ccf23ef5',
    detail:
      'Article 32 distinguishes birth and naturalisation and assigns application procedures and conditions involving another nationality to organic law.',
  },
  IN: {
    name: 'India',
    digest: '02db82fd6cb0d2e3add904ecf9093653a903954fd5fe679174b8a55c0dbedf6b',
    detail:
      'Article 5 concerns citizenship when the Constitution came into force. Its five-year residence test is historical. Consult current nationality legislation for applications.',
  },
  ID: {
    name: 'Indonesia',
    digest: 'f757fc803ed1887f2e3cdcbbd774ae93cf115f81f148f4affe36b1aef1151f12',
    detail:
      'Article 26 distinguishes foreign residents from people of foreign origin legally recognised as citizens. Check citizenship legislation for acquisition conditions.',
  },
  IR: {
    name: 'Iran, Islamic Republic of',
    digest: 'c61f9e84a4205ab2c8880f93235be8692d7c77b9bd0cd4c92480593b96695390',
    detail:
      'Article 42 provides for foreign nationals to acquire citizenship under Iranian law and addresses when it may be withdrawn.',
  },
  IQ: {
    name: 'Iraq',
    digest: 'd7ea4b569cbc0ef47e2244f20e246db924b78c8dd4332d04808ade6c4ec1eada',
    detail:
      'Article 18 recognises citizenship through either an Iraqi father or an Iraqi mother and refers to implementing legislation.',
  },
  JP: {
    name: 'Japan',
    digest: '5e642d6aa32a18cc187ef8dbfd7b7bee79c2278a6c0a40ba763d5fef830d24c8',
    detail:
      'Article 10 assigns nationality rules to legislation. Consult the nationality statute for acquisition conditions and procedure.',
  },
  JO: {
    name: 'Jordan',
    digest: '8afe83c5fdf317334c375ec6a45b952b460cbbc5382b2426d0ba16631d2511da',
    detail:
      'Article 5 assigns nationality rules to legislation. Consult the nationality statute for acquisition conditions and procedure.',
  },
  KZ: {
    name: 'Kazakhstan',
    digest: 'f04b962473424bbf7064cdd260d0bf649a7e2ffb2256d3dcdd3b9fd65347e128',
    detail:
      'Article 10 leaves acquisition and termination to statute and states that foreign citizenship of a Kazakhstani citizen is not recognised.',
  },
  KP: {
    name: 'Korea, Democratic People’s Republic of',
    digest: 'b978d8eafb939da5e4f1cd5548e038874c36c660e0e63e64d4b6eb4eb1b967bb',
    detail:
      'Article 62 directs applicants to the Law on Nationality for citizenship requirements.',
  },
  KR: {
    name: 'Korea, Republic of',
    digest: '7c5eccb844dac4471d2ffbbae2b0e1c484aae03b957be098f99135ecd79c9cf6',
    detail:
      'Article 2 assigns nationality rules to legislation. Consult the nationality statute for acquisition conditions and procedure.',
  },
  KW: {
    name: 'Kuwait',
    digest: 'b4ef33324496770a11e0f8591ef969c74f00678cd33f76e92dfa498e41ed6771',
    detail:
      'Article 27 leaves citizenship criteria to legislation and limits relinquishment and withdrawal to cases the law allows.',
  },
  KG: {
    name: 'Kyrgyzstan',
    digest: '16175380ec4e23afe5451a60b07939a5b92a359f32bf5751dd05a5f7ddcabefc',
    detail:
      'Article 51 refers recognition of another nationality to national laws and international treaties. Check the applicable treaty before relying on dual status.',
  },
  LA: {
    name: 'Lao People’s Democratic Republic',
    digest: 'bfb984c51a9b448eba8930a171bfede88c2d7ba1cfb71d9fad950752e409a16c',
    detail:
      'Article 70 identifies the government as the authority approving nationality grants and revocations. Article 34 refers to national law.',
  },
  LB: {
    name: 'Lebanon',
    digest: '9846d2a57a29e93b99a23758e8a730671323a6a1856ba7bc095cdb4fa9c207eb',
    detail:
      'Article 6 leaves acquisition, retention and loss of nationality to legislation. Check the nationality statute for the applicable route.',
  },
  MY: {
    name: 'Malaysia',
    digest: '5ee18c8995abf29393016933e3957c4b96114bf82575984b6199d9bd2eb90115',
    detail:
      'Article 19 lists residence, intent to stay permanently, good character and knowledge of Malay among the naturalisation criteria.',
  },
  MV: {
    name: 'Maldives',
    digest: '5ed29864723041d4cf2bd6eeac5655e85f4b2790204382eefde73fdbd8f81edd',
    detail:
      'Article 9 covers children of citizens and acquisition by foreigners under legislation. Its religious eligibility provision excludes non-Muslim applicants.',
  },
  MN: {
    name: 'Mongolia',
    digest: '4b755a6c48a0411a01454d53f47de99b408c8c495361c49f1f2e5bac25c853cf',
    detail:
      'Article 15 reserves acquisition and loss procedures to legislation and prohibits deprivation of citizenship.',
  },
  MM: {
    name: 'Myanmar',
    digest: '5d37eeef935b96086db0a7a840679ef8a29a8a7d74b7327aac09f02141bb9277',
    detail:
      'Section 346 assigns naturalisation and revocation to legislation. Check current citizenship law for the relevant category and conditions.',
  },
  NP: {
    name: 'Nepal',
    digest: 'f110a6091a9165756472569e910bd843848f6525786e4b185586caf520ff21ac',
    detail:
      'Article 11 addresses citizenship by origin and naturalisation. Article 14 provides a separate non-resident status for qualifying people who acquired foreign citizenship.',
  },
  OM: {
    name: 'Oman',
    digest: '875714cffeb92f4d485e019ecb819ee32746f1c269170806df9c1495a2045fb3',
    detail:
      'Article 19 places nationality under legislation and limits loss or withdrawal to cases permitted by law.',
  },
  PK: {
    name: 'Pakistan',
    digest: '16cf486bc8429a9ae6faec2d766dd5f73d0fbb1e1e5e1a96f02f3e7b7c07c079',
    detail:
      'The Fourth Schedule places nationality and naturalisation on the Federal Legislative List. Check federal legislation for eligibility.',
  },
  PS: {
    name: 'Palestine',
    digest: 'f6b29acea84a591aef317f5cbe8bf26e7af71103d83d695cb3a9810e6f94a8ef',
    detail:
      'Article 7 assigns Palestinian citizenship to legislation. Confirm the currently applicable rules with the competent authority.',
  },
  PH: {
    name: 'Philippines',
    digest: 'acd30040d848a363d2b240d2e6fde83528b2bb572763a1e1badb7d64e8d5c885',
    detail:
      'Article IV section 1 recognises citizenship through either Filipino parent and naturalisation under legislation. Section 2 defines natural-born citizens.',
  },
  QA: {
    name: 'Qatar',
    digest: 'e11685a84edfaaab51b169cd44682cf8ec59690d41cd97c0debe94103e697f6f',
    detail:
      'Article 41 assigns nationality rules to a law with constitutional force. Check the nationality legislation for the route and conditions.',
  },
  SA: {
    name: 'Saudi Arabia',
    digest: '25736865a53d32e0dea9e446fcec24320dd16515d85d30d776fc685a97c4ea24',
    detail:
      'Basic Law, Article 35 assigns nationality rules to legislation. Consult the nationality statute for acquisition conditions and procedure.',
  },
  SG: {
    name: 'Singapore',
    digest: '3a2ce950510e82226e4bc649e216d145075829b9b5cc6a3652b47dd17b6401d0',
    detail:
      'Article 123 addresses registration. Article 127 describes discretionary naturalisation with residence, intent to remain permanently, good character and national language conditions.',
  },
  LK: {
    name: 'Sri Lanka',
    digest: 'a1477b8f27f01d6f0ab12a53fbeec2c1693ec19da75d1f3c209c96ca95b7215e',
    detail:
      'Article 26 recognises a common citizenship status acquired through descent or registration. The Ninth Schedule reserves naturalisation to national authorities.',
  },
  SY: {
    name: 'Syrian Arab Republic',
    digest: '1b409c94f1baed1b7443f214a1c6a173ffb2c1a07045a46ffce297f3044c2a38',
    detail:
      'Article 48 assigns nationality rules to legislation. Consult the nationality statute for acquisition conditions and procedure.',
  },
  TJ: {
    name: 'Tajikistan',
    digest: '3ebefa42729da18ef51814378a1ee485c81ee3748188954395c01e5573c6b8b5',
    detail:
      'Article 15 limits recognition of another nationality to cases covered by legislation or interstate treaties.',
  },
  TH: {
    name: 'Thailand',
    digest: '39093c70848b8a0bee3666a119913baadc8742b21d13a5018140b2fe6b6eb6ac',
    detail:
      'Section 39 protects nationality acquired by birth against revocation. Check current nationality legislation for conditions applicable to naturalised citizens.',
  },
  TL: {
    name: 'Timor-Leste',
    digest: '68aa98d90f49ca8de7fbcbc6b185fed0ec93b84d108f74b74e277db341b80122',
    detail:
      'Section 3 distinguishes original citizenship and acquired citizenship. It sets out categories of original citizens born in the territory.',
  },
  TR: {
    name: 'Türkiye',
    digest: 'c3bdfd35ed0c15ddc4f7ff5bbb1c67688b0c47055aa78e6246e71d1b4ce65a02',
    detail:
      'Article 66 recognises citizenship through either Turkish parent. Other acquisition conditions are set by legislation.',
  },
  TM: {
    name: 'Turkmenistan',
    digest: '8c7f46b54a52f379cb36624eb5a95acf6210cfe43d71e685c7942c29d104d3b1',
    detail:
      'Article 10 assigns citizenship rules to legislation and states that another nationality is not recognised for citizens of Turkmenistan.',
  },
  AE: {
    name: 'United Arab Emirates',
    digest: 'b0bf3887c00d9e8f7d0dde8c3ce4ab990556cdb4cef856cad90d66970244b6a4',
    detail:
      'Article 120 assigns federal nationality to the exclusive legislative and executive jurisdiction of the UAE. Article 8 addresses national status.',
  },
  UZ: {
    name: 'Uzbekistan',
    digest: 'ea9204ffc9d9977af50f7595aaec10b2619ec9ee8f99f20c047bf4f09d596f4e',
    detail:
      'Article 109 assigns decisions on citizenship matters to the President. Article 22 establishes uniform citizenship throughout the country.',
  },
  VN: {
    name: 'Viet Nam',
    digest: 'a7f183303a7b125c253b92b244111e381bc8b8f13c80b3c0738d6cdbebaed799',
    detail:
      'Article 88 assigns decisions on naturalisation, renunciation, restoration and deprivation of Vietnamese citizenship to the President.',
  },
  YE: {
    name: 'Yemen',
    digest: 'e4fea81c1559107561a6bd200591da83e5395d47bd11960a82e25707440d3366',
    detail:
      'Article 44 refers nationality to legislation and limits withdrawal of acquired nationality to circumstances allowed by law.',
  },
  AL: {
    name: 'Albania',
    digest: 'd42454790e823e7928f20977f0c48ca5248e9b665ceccc0fb71ab28efb216bb3',
    detail:
      'Article 19 recognises automatic citizenship through at least one Albanian parent and leaves other acquisition routes to legislation.',
  },
  AD: {
    name: 'Andorra',
    digest: 'fdc7a4e43bbaf1268920edbdf8b8f3d3a50ca8ef42a6b05a7ccc7aee5ef795b3',
    detail:
      'Article 7 refers acquisition and loss to a Qualified Law. It addresses loss of Andorran nationality when another is acquired or retained, subject to statutory periods.',
  },
  AT: {
    name: 'Austria',
    digest: 'd673ffa253021ca7f69865567cfd0baaf4922f8b0db7591621105ac27a7553a0',
    detail:
      'Article 11 assigns nationality legislation to the federal government and implementation to the provinces. Check the authority in your province.',
  },
  BY: {
    name: 'Belarus',
    digest: '3980adc22f3b95ef6d247062a01a6e73ebc3970eae9841281f4edf24a6bb98dc',
    detail:
      'Article 10 places acquisition and termination under legislation and protects the right to change citizenship.',
  },
  BE: {
    name: 'Belgium',
    digest: '0ab30dea242a8a9bfa1874d68e905e98ee9e60d940d9763ca00caca2e9a23a33',
    detail:
      'Article 9 identifies the federal legislature as the authority granting naturalisation. Check the citizenship code for eligibility and procedure.',
  },
  BA: {
    name: 'Bosnia and Herzegovina',
    digest: '07484269d741e594784fa86a26d42eea57dbaed6168b5439832dfe421ae5ebad',
    detail:
      'Article I paragraph 7 distinguishes national citizenship regulated by the Parliamentary Assembly from citizenship regulated by each Entity.',
  },
  BG: {
    name: 'Bulgaria',
    digest: '5ea4412129ac8f8f0120744d8f965968c34ed9f0e3793776196130592fa9a292',
    detail:
      'Article 25 covers descent through either Bulgarian parent and birth in Bulgaria where the child has no other citizenship by origin.',
  },
  HR: {
    name: 'Croatia',
    digest: '1d5750dd11bbf1832d7f747ca483ab4162a0e09b58642ed3026e20196ee66f86',
    detail:
      'Article 9 leaves the acquisition and revocation of citizenship to legislation. Check the current citizenship statute for application requirements.',
  },
  CZ: {
    name: 'Czech Republic',
    digest: '565281558145328c8e50b342e48fd68c74617780b2771ad59d54e21408c081d8',
    detail:
      'Article 12 of the 1993 Constitution assigns acquisition and loss to statute and protects against involuntary deprivation of citizenship.',
  },
  DK: {
    name: 'Denmark',
    digest: 'ebc3e78569527aa9536beba6e9f1f334e3823d3930e245525bda783357327b9d',
    detail:
      'Section 44 provides for naturalisation by statute. Check current parliamentary naturalisation procedures and application conditions.',
  },
  EE: {
    name: 'Estonia',
    digest: '8124b9bba0b5634c9e0e3c145f9965513bdd90f522f835eb6c7247d1737dee1b',
    detail:
      'Section 8 recognises citizenship by birth through one Estonian parent and restoration for people who lost citizenship as minors.',
  },
  FI: {
    name: 'Finland',
    digest: 'e5874cae5cb54878748b8b16afc334bbd5adc1026ad750e3a75fe6a0f4175c31',
    detail:
      'Section 5 provides for citizenship by notification or application subject to statutory criteria. It also addresses nationality through parents.',
  },
  FR: {
    name: 'France',
    digest: 'a85964dc78de5e88cb256632ec0f71f056b5bde035c98c4f61f730cc8ff078ee',
    detail:
      '1958 Constitution, Article 34 assigns nationality rules to legislation. Consult the nationality statute for acquisition conditions and procedure.',
  },
  DE: {
    name: 'Germany',
    digest: '341c3e9c1e2d2d11450e6168e35d8681ea6607e5140058b0532dc4191ca03a1c',
    detail:
      'Article 116 includes restoration on application for people deprived of German citizenship on specified grounds during the Nazi era and their descendants.',
  },
  GR: {
    name: 'Greece',
    digest: '134ebcc2e6f2aef9bb2e5be6b6c895bd9e732c9b5f7bf3291fe62094fee22d49',
    detail:
      'Article 4 assigns citizenship qualifications to legislation and addresses limited circumstances for withdrawal, including voluntary acquisition of another nationality.',
  },
  HU: {
    name: 'Hungary',
    digest: 'c80dece941b85ca3924c88fe3040c9b171d7d64679e016cccfa2e14cbebf41a1',
    detail:
      'Article G recognises citizenship by birth through a Hungarian parent and assigns other routes to a cardinal Act.',
  },
  IS: {
    name: 'Iceland',
    digest: '5757aa2f1517f930b1d3c9589ac6900313192c53edb697b61e927232437186dd',
    detail:
      'Article 66 refers grants to foreigners to legislation and allows loss to be provided by law on acquiring another nationality. Check current legislation on dual status.',
  },
  IE: {
    name: 'Ireland',
    digest: 'b1d0bbe04deb8b175b8b7e6f562a70180a149fa34b7624d8ccb1c122a0e22734',
    detail:
      'Article 9 assigns future acquisition and loss to legislation. Its opening provisions concern the transition from the Irish Free State.',
  },
  IT: {
    name: 'Italy',
    digest: '20b1847afda328d3e06ce3f92ded51ec6b231379bc18f0f0a130fe2e3f46b8e5',
    detail:
      'Article 22 protects against loss of citizenship on political grounds. Check current citizenship legislation for acquisition routes.',
  },
  LI: {
    name: 'Liechtenstein',
    digest: 'c280a789ea5f4661a9960c73196c067d1e1adb7945793d161055dfb24a9ecf7b',
    detail:
      'Article 30 leaves acquisition and loss of citizenship to legislation. Check the current nationality law for application requirements.',
  },
  LT: {
    name: 'Lithuania',
    digest: '4e9922609b25d4fa3980dac080f922cbac5f58e0ee69262172d9e481585259ff',
    detail:
      'Article 12 recognises birth and statutory acquisition routes. It limits multiple nationality to specific exceptions established by law.',
  },
  LU: {
    name: 'Luxembourg',
    digest: 'f3bb4da9beac890127ccea008ff46d5a21b3ab06ccd73d38df39d80743fe2ba5',
    detail:
      'Article 9 of the indexed text leaves acquisition, retention and loss of nationality to statute. Verify current numbering and nationality legislation.',
  },
  MT: {
    name: 'Malta',
    digest: '02582a4029ddfe1b1b9c1d3f570a7b8efd8ce03e9f61e6a07ca6254af3cddd5b',
    detail:
      'Article 22 allows dual or multiple citizenship under Maltese law and leaves acquisition, renunciation and loss to legislation.',
  },
  MD: {
    name: 'Moldova, Republic of',
    digest: 'e6533ae5f19092651fe43cfbe7da1e2be44ddbca9ca893a8615c899f4b558c99',
    detail:
      'Article 17 assigns acquisition, retention and withdrawal to organic law and protects against arbitrary deprivation of citizenship.',
  },
  MC: {
    name: 'Monaco',
    digest: 'd0cb60e17795c78295e8688bc3dbd99d493c1450b06173073b8f55a4c9266eee',
    detail:
      'Article 18 assigns eligibility and the circumstances for depriving naturalised citizens of nationality to legislation.',
  },
  ME: {
    name: 'Montenegro',
    digest: '70d1653bc04fe4b8ac558779bd602bced7ee1f43edf2bf6c3a7613b3c6c16e8d',
    detail:
      'Article 91 requires a majority of all members of Parliament for laws governing citizenship. Look to those laws for the application process.',
  },
  NL: {
    name: 'Netherlands',
    digest: '0f061dac900ee9ad7328563688c37fe7a102bb101dd7b0e729fff617b9cb318f',
    detail:
      'Article 2 assigns nationality rules to legislation. Consult the nationality statute for acquisition conditions and procedure.',
  },
  MK: {
    name: 'North Macedonia',
    digest: 'ca284faef74d0b847587d1f1273f839f956d6a34598e8e927708b713bdb56fa2',
    detail:
      'Article 4 leaves citizenship to legislation and protects citizens against deprivation of their nationality.',
  },
  PL: {
    name: 'Poland',
    digest: '7e7e1d700d75fe8fc082946692175ca6c8a6d1f498c310069d3fa33ba237dc1b',
    detail:
      'Article 34 recognises citizenship by birth to Polish parents and leaves other acquisition routes to statute. It links loss of citizenship to renunciation.',
  },
  PT: {
    name: 'Portugal',
    digest: 'a59ac64159708356ceb4862da76bfbc3ade2798343382ebc8183debe4fb8cdc5',
    detail:
      'Article 164 gives the Assembly of the Republic exclusive power to legislate on acquiring, losing and reacquiring citizenship. Check the nationality law.',
  },
  RO: {
    name: 'Romania',
    digest: 'd7985aec95e6bd6d55dca2e80af5653798be3263a64236aa347f36fbdde47db1',
    detail:
      'Article 5 assigns acquisition, retention and loss to organic law and protects citizenship acquired by birth against withdrawal.',
  },
  RU: {
    name: 'Russian Federation',
    digest: '9f194e0f6e4455e6b8d55f07921311a65dfcea5afaec20784f4eb773ac0b2103',
    detail:
      'Article 6 assigns acquisition and termination to federal legislation and recognises equal citizenship regardless of the acquisition route.',
  },
  RS: {
    name: 'Serbia',
    digest: '4b331f96a62d33715e29cba56e2aa9c371ea5707ca8a492851ec316767c39831',
    detail:
      'Article 38 assigns acquisition and termination to legislation and protects the right to change citizenship.',
  },
  SK: {
    name: 'Slovakia',
    digest: 'f1c57fa03b828fe0f98e76a29a8f6135a33ca2640c6b4546a8d6aad14351d9c9',
    detail:
      'Article 5 refers acquisition and loss to legislation and protects against involuntary deprivation of citizenship.',
  },
  SI: {
    name: 'Slovenia',
    digest: '4d7439b7e2e39dfbfbf5547a12e234975607deb9d8ffda90cc800222d7c13f2b',
    detail:
      'Article 12 assigns nationality rules to legislation. Consult the nationality statute for acquisition conditions and procedure.',
  },
  ES: {
    name: 'Spain',
    digest: 'c2ec20d29cf703988a02f81570a542966731935dc0ea93cf88b581e8f93df2da',
    detail:
      'Section 11 assigns acquisition and loss to legislation and provides for dual-nationality treaties. Check which treaty and statutory rules apply to your nationality.',
  },
  SE: {
    name: 'Sweden',
    digest: 'dfe2e4fa4f7ea0dc9cdeb8843e48e481197bdfec610d76b3cdde41eb758e1a71',
    detail:
      'Chapter 2 article 7 of the Instrument of Government addresses protection against loss of citizenship for current and former residents and rules for children.',
  },
  CH: {
    name: 'Switzerland',
    digest: '17455c982b70a4159560e3d0e902db5e829788831271c96b9623c1ffd73719d4',
    detail:
      'Article 38 assigns minimum naturalisation requirements and permits to the Confederation. Cantons handle naturalisation subject to those requirements.',
  },
  UA: {
    name: 'Ukraine',
    digest: 'c486f230a4afc1260fe99a7aeb4d7ff8288423eb3bc33e4d500998062081b3c8',
    detail:
      'Article 4 assigns acquisition and termination to legislation. Check current citizenship law for the effect of the constitutional single-citizenship principle.',
  },
  GB: {
    name: 'United Kingdom of Great Britain and Northern Ireland',
    digest: 'a8fa142f7f4c086fcdb508b04a10d91e727c9d9d701f94dd63406e061c7cba48',
    detail:
      'Section 6 of the British Nationality Act 1981 directs adult naturalisation applicants to Schedule 1. The Secretary of State decides applications.',
  },
  AU: {
    name: 'Australia',
    digest: '55b1304ab1998a302ad31bf3068db51f2903ccf53488116504fd4b34bbc23080',
    detail:
      'Section 51 gives the Commonwealth Parliament power over naturalisation. Check federal citizenship legislation for application criteria.',
  },
  FJ: {
    name: 'Fiji',
    digest: '19361ac9e32c1eacd0d6b88e87065f1feeff7e5cb7881628af51e1287b6111ae',
    detail:
      'Section 5 lists birth, registration and naturalisation as acquisition routes and recognises multiple citizenship.',
  },
  KI: {
    name: 'Kiribati',
    digest: '6c57172a4ca38de694451103c8bd3d95ca1148edfd4e921df9f4330e3a591d6d',
    detail:
      'Section 26 describes registration on application for women who marry a citizen in specified circumstances. Section 28 authorises additional routes by legislation.',
  },
  MH: {
    name: 'Marshall Islands',
    digest: 'bd44214202e3e8d7b0fd34c85a0c71669310048c99b9e5f9a44eadea6281bd51',
    detail:
      'Article XI section 2 describes High Court registration for a parent of a citizen after at least three years of residence, subject to disqualifications.',
  },
  FM: {
    name: 'Micronesia, Federated States of',
    digest: '309fadbaaf25da2e1174bd090ddcc6f113a9b6df35fb4eeecf5cefe993b0e28c',
    detail:
      'Article IX section 2 gives Congress power over immigration, naturalisation and citizenship. Check federal legislation for conditions.',
  },
  NR: {
    name: 'Nauru',
    digest: 'dacede346075253c8cf15f9d5463fbcba960e88d019e94465f92a17d523ba58c',
    detail:
      'Article 75 empowers Parliament to legislate on acquiring citizenship for people outside the constitutional eligibility categories.',
  },
  PW: {
    name: 'Palau',
    digest: '742bfa8aded9c6e36cd8f33db441c6cb3d15b4b05d051062ab25ed3f7c4e9c3b',
    detail:
      'Article III section 4 addresses rights based on Palauan ancestry. Article IX section 5 empowers legislators to establish a naturalisation system.',
  },
  PG: {
    name: 'Papua New Guinea',
    digest: 'db669f7e3c45c8e12c1ebf5ba3fe12cc6bd207c3620a23d7f98d42430570686d',
    detail:
      'Section 67 describes at least eight years of continuous residence, language and character conditions and a loyalty declaration. Check exceptions to renunciation.',
  },
  SB: {
    name: 'Solomon Islands',
    digest: 'd5be879d1a33bfd3a363c7febcd0a951f73dbc5c6f78bf9f65de6912b4203922',
    detail:
      'Section 20 covers historical independence arrangements. Section 25 empowers Parliament to legislate on additional citizenship routes.',
  },
  TO: {
    name: 'Tonga',
    digest: '1698b81a8f4392f4e9770fda359707e0b2e53f30b4248a89a8b5fe0a708c1f13',
    detail:
      'Clause 29 describes at least five years of residence, royal consent and an oath of allegiance for naturalisation.',
  },
  TV: {
    name: 'Tuvalu',
    digest: '8cc5110abf3d0186258ff8c5e38b5ccaccda4e6cce0f1b6c01df735656e7223b',
    detail:
      'Section 48 allows Parliament to legislate on citizenship for applicants outside the constitutional categories and on renunciation.',
  },
  VU: {
    name: 'Vanuatu',
    digest: 'a27ebe99dcdc2ad03632c00fe779e6ce2fee1c1d3361884116b26c746682e76c',
    detail:
      'Article 12 describes at least ten years of continuous residence immediately before application and allows Parliament to prescribe further conditions.',
  },
};

export function citizenshipRows(pages) {
  const { facets } = pages[0];
  const links = new Set(parseLinks(facets.map((f) => f.url)));
  const matches = new Map();
  for (const { records, collectedAt } of pages) {
    for (const { name, text } of records) {
      if (!text) {
        throw new Error(`Missing English text for ${name}`);
      }
      if (!matches.has(name)) {
        matches.set(name, { texts: [], collectedAt });
      }
      matches.get(name).texts.push(text);
    }
  }
  if (matches.size !== Object.keys(countries).length) {
    throw new Error('Check UN Women country coverage');
  }
  const changed = [];
  const rows = Object.entries(countries).map(
    ([code, { name, digest, detail }]) => {
      const facet = facets.find((item) => item.name === name);
      const source = matches.get(name);
      if (
        !facet ||
        !links.has(facet.url) ||
        !facet.url.startsWith(`${citizenship}&f%5B1%5D=unstatscountry%3A`) ||
        source?.texts.length !== facet.count
      ) {
        throw new Error(`Incomplete citizenship index for ${name}`);
      }
      const observed = createHash('sha256')
        .update(JSON.stringify(source.texts.sort()))
        .digest('hex');
      if (observed !== digest) {
        changed.push(`${code} at ${facet.url} (observed SHA-256 ${observed})`);
      }
      return {
        code,
        title: 'UN Women · constitutional database',
        url: facet.url,
        collectedAt: source.collectedAt,
        detail,
      };
    }
  );
  if (changed.length) {
    throw new Error(
      `Review the changed citizenship provisions and update the summaries and digests together for ${changed.join(', ')}`
    );
  }
  return rows;
}

export async function collectCitizenship() {
  return citizenshipRows(await withBrowser(collectPages));
}

if (import.meta.main) {
  const data = await collectCitizenship();
  await writeFile(
    'site/data/citizenship.json',
    `${JSON.stringify(data, null, 2)}\n`
  );
}
