/* global document, navigator, localStorage, window, URL */
import {
  convert,
  counts,
  estimate,
  languagePreference,
  passportRoute,
  quote,
  rankOffers,
} from './model.js';
import { translate } from './messages.js';

const screen = (selector) => document.querySelector(selector);
const icons = {
  passport:
    'M5 3h13v18H5z M8 17h7 M15 10a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0 M8 10h7 M11.5 6.5v7',
  language:
    'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20',
  currency: 'M20 8H5a2 2 0 0 1 0-4h13v4M3 6v12q0 2 2 2h15V8m1 4h-6v4h6z',
  destination:
    'M19 10q0 5-7 12-7-7-7-12a7 7 0 1 1 14 0M14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
  chevron: 'M6 9l6 6 6-6',
  formation: 'M4 21V4h11v17M9 8h1M9 12h1M9 16h1m5-6h5v11M2 21h20',
  migration:
    'M3 12l7 2 6-8q2-3 5-3 0 3-3 5l-8 6 2 7-2 1-4-5-4-1 2-2z M13 9 5 5l-2 2 7 5 M14 12l4 8-2 1-5-6',
  providers:
    'M2 20v-2q0-5 7-5t7 5v2 M12.5 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0 M16 4a3.5 3.5 0 0 1 0 7m2 3q4 1 4 6',
  budget:
    'M5 2h14v20H5zM8 6h8v3H8zM8 13h.1m3.9 0h.1m3.9 0h.1M8 17h.1m3.9 0h.1m3.9 0h.1',
  sources: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  direct: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21q0-7 8-7t8 7',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  external: 'M7 17 18 6M8 6h10v10',
  check: 'M5 12l4 4L19 6',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 6v6l4 2',
};
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', icons[name]);
  svg.append(path);
  return svg;
}

function el(tag, className, ...children) {
  const node = document.createElement(tag);
  node.className = className;
  node.append(
    ...children.filter((child) => child !== null && child !== undefined)
  );
  return node;
}

function button(label, action, className = 'button') {
  const node = el('button', className, label);
  node.type = 'button';
  node.onclick = action;
  return node;
}

function link(label, href) {
  const a = el('a', '', label, icon('external'));
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

function readPreferences() {
  try {
    return JSON.parse(localStorage.getItem('atlas')) || {};
  } catch {
    return {};
  }
}

let guide;
let countries;
let profile;
let entity;
let offers;
let selected = null;
let data = {};
const checked = new Set();
const settings = readPreferences();
const state = { section: 'formation', type: 'company', route: 'direct' };
const sections = ['formation', 'migration', 'providers', 'budget', 'sources'];
const t = (key) => translate(state.language, key);
const local = (text) =>
  state.language === 'es' ? (guide.es[text] ?? text) : text;
const destinations = () =>
  new Intl.DisplayNames(state.language, { type: 'region' });
const country = (code) => destinations().of(code);
const flag = (code) =>
  String.fromCodePoint(...[...code].map((c) => c.charCodeAt(0) + 127397));
const money = (value, currency = state.currency) =>
  new Intl.NumberFormat(state.language, {
    style: 'currency',
    currency,
    currencyDisplay: 'symbol',
  }).format(value);
const convertTo = (value, from, to = state.currency) =>
  convert(value, from, to, guide.rates.rates);
const date = (value) =>
  new Intl.DateTimeFormat(state.language, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
    timeZoneName: 'short',
  }).format(new Date(value));

function savePreferences() {
  const { code, language, currency, passport } = state;
  try {
    localStorage.setItem(
      'atlas',
      JSON.stringify({ code, language, currency, passport })
    );
  } catch {
    // Storage is optional in private browsing.
  }
}

function start(bundle) {
  guide = bundle;
  countries = new Map(guide.world.map((item) => [item.code, item]));
  state.code = countries.has(settings.code) ? settings.code : 'GB';
  state.language = ['en', 'es'].includes(settings.language)
    ? settings.language
    : languagePreference(navigator.languages ?? [navigator.language]);
  state.passport = countries.has(settings.passport) ? settings.passport : '';
  state.currency = Object.hasOwn(guide.rates.rates, settings.currency)
    ? settings.currency
    : state.language === 'es'
      ? 'EUR'
      : 'USD';
  screen('#loading').hidden = true;
  render();
}

function setSection(section) {
  state.section = section;
  render();
  screen('#sections').scrollIntoView({ block: 'nearest' });
  screen('#sections [aria-current]').focus({ preventScroll: true });
}

function change(key, value) {
  if (key === 'code' || key === 'type') {
    checked.clear();
    selected = null;
    data = {};
    if (key === 'code') {
      state.type = 'company';
    }
  }
  if (key === 'passport') {
    checked.delete(0);
  }
  if (key === 'route') {
    delete data.agent;
    delete data.filing;
    checked.clear();
  }
  state[key] = value;
  savePreferences();
  render();
  const control = key === 'route' ? '.segment[aria-pressed="true"]' : `#${key}`;
  screen(control)?.focus({ preventScroll: true });
}

function select(key, label, options, current, prefix, suffix) {
  const node = el('select', '');
  node.id = key;
  node.setAttribute('aria-label', label);
  const add = (parent, items) => {
    for (const [id, name] of items) {
      const option = el('option', '', name);
      option.value = id;
      parent.append(option);
    }
  };
  for (const [id, value] of options) {
    if (Array.isArray(value)) {
      const group = el('optgroup', '');
      group.label = id;
      add(group, value);
      node.append(group);
    } else {
      add(node, [[id, value]]);
    }
  }
  node.value = state[key];
  node.onchange = () => change(key, node.value);
  return el(
    'label',
    'picker',
    prefix,
    el('span', 'value', current),
    suffix,
    icon('chevron'),
    node
  );
}

function header() {
  document.documentElement.lang = state.language;
  const locations = destinations();
  const choices = [...countries.keys()]
    .map((key) => [key, locations.of(key)])
    .sort((a, b) => a[1].localeCompare(b[1], state.language));
  const currencies = new Intl.DisplayNames(state.language, {
    type: 'currency',
  });
  const currencyOptions = Object.keys(guide.rates.rates)
    .sort()
    .map((code) => [code, `${code} · ${currencies.of(code)}`]);
  screen('#preferences').replaceChildren(
    select(
      'passport',
      t('passport'),
      [['', t('choose')], ...choices],
      state.passport
        ? `${flag(state.passport)} ${state.passport}`
        : t('passport'),
      icon('passport')
    ),
    select(
      'currency',
      t('currency'),
      currencyOptions,
      state.currency,
      icon('currency')
    ),
    select(
      'language',
      t('language'),
      [
        ['en', 'English'],
        ['es', 'Español'],
      ],
      state.language === 'es' ? 'Español' : 'English',
      icon('language')
    )
  );
  const destination = screen('#destination');
  destination.hidden = false;
  destination.className = state.code === 'GB' ? 'london' : 'global';
  const groups = [
    [t('detailed'), choices.filter(([id]) => guide.profiles[id])],
    [t('all'), choices.filter(([id]) => !guide.profiles[id])],
  ];
  destination.replaceChildren(
    el('div', 'eyebrow', icon('destination'), t('destination')),
    el(
      'h1',
      '',
      select(
        'code',
        t('destination'),
        groups,
        country(state.code),
        el('span', 'flag', flag(state.code))
      )
    ),
    el('p', '', t(profile ? 'profile' : 'directory'))
  );
  const nav = screen('#sections');
  nav.setAttribute('aria-label', t('profile'));
  nav.replaceChildren(
    ...sections.map((key) => {
      const node = button(t(key), () => setSection(key), 'tab');
      node.prepend(icon(key));
      if (state.section === key) {
        node.setAttribute('aria-current', 'page');
      }
      return node;
    })
  );
}

function sourceRow(source, collectedAt) {
  const check = guide.checks?.[source.url];
  const stamp = source.collectedAt ?? collectedAt;
  return el(
    'div',
    'source',
    link(source.title, source.url),
    el('small', '', `${t('collected')} · ${date(stamp)}`),
    check
      ? el(
          'small',
          check.unavailable || check.changed ? 'warning' : '',
          `${t(check.unavailable ? 'unavailable' : check.changed ? 'changed' : 'fetched')} · ${date(check.checkedAt)}`
        )
      : null
  );
}

function details(title, nodes, open = false) {
  const box = el('details', '', el('summary', '', title), ...nodes);
  box.open = open;
  return box;
}

function localSources(kinds) {
  const rows = countries
    .get(state.code)
    .sources.filter(
      ({ kind, url }) =>
        kinds.includes(kind) &&
        (!url.startsWith('https://www.gov.uk/foreign-travel-advice') ||
          state.passport === 'GB')
    );
  for (const item of Object.values(guide.references)) {
    if (item.code === state.code && kinds.includes(item.kind)) {
      rows.push(item);
    }
  }
  if (kinds.includes('business')) {
    for (const { code, url } of guide.portals.portals) {
      if (code === state.code) {
        rows.push({
          title: `UNCTAD · ${new URL(url).hostname}`,
          url,
          collectedAt: guide.portals.collectedAt,
        });
      }
    }
  }
  return rows;
}

function resources(items, collectedAt, open = false) {
  if (!items.length) {
    return null;
  }
  return details(
    `${t('related')} (${items.length})`,
    items.map((item) => sourceRow(item, collectedAt)),
    open
  );
}

function directory() {
  const { authorities, forms } = countries.get(state.code);
  const groups = [];
  for (const [key, items, base] of [
    ['authority', authorities, 'registration-authorities'],
    ['forms', forms, 'entity-legal-forms'],
  ]) {
    if (!items.length) {
      continue;
    }
    const entries = items.map(({ name, url, code, jurisdiction }) => {
      const title = jurisdiction ? `${name} · ${jurisdiction}` : name;
      return el(
        'li',
        '',
        url ? link(title, url) : title,
        ' ',
        link(
          code,
          `https://api.gleif.org/api/v1/${base}/${encodeURIComponent(code)}`
        )
      );
    });
    groups.push(
      details(`${t(key)} (${items.length})`, [
        el('small', '', t('indexed')),
        el('ul', 'directory', ...entries),
      ])
    );
  }
  return groups;
}

function setupControls() {
  const types = profile?.entities.map(({ type }) => type) ?? [
    'company',
    'sole',
    'nonprofit',
    'other',
  ];
  const options = types.map((type) => {
    const name = profile?.entities.find((item) => item.type === type)?.name;
    return [type, name ? `${t(type)} · ${name}` : t(type)];
  });
  const controls = el(
    'div',
    'controls',
    el(
      'div',
      'field',
      el('small', '', t('type')),
      select('type', t('type'), options, t(state.type), icon('formation'))
    )
  );
  if (state.section === 'formation') {
    const routes = el('div', 'segments');
    for (const key of guide.rules.routes) {
      const option = button(
        t(key),
        () => {
          if (state.route !== key) {
            change('route', key);
          }
        },
        'segment'
      );
      option.setAttribute('aria-pressed', String(state.route === key));
      option.prepend(icon(key === 'direct' ? 'direct' : 'providers'));
      routes.append(option);
    }
    controls.append(el('div', 'field', el('small', '', t('route')), routes));
  }
  return controls;
}

function eligibility() {
  const kind = passportRoute(state.passport, state.code, guide.rules.EU);
  const lines = [el('p', '', t(kind === 'choose' ? 'passportTip' : kind))];
  if (kind === 'freeMovement') {
    lines.push(sourceRow(guide.references.mobility));
  }
  if (
    kind === 'foreign' &&
    guide.rules.Schengen.includes(state.code) &&
    !guide.rules.EU.includes(state.passport) &&
    !['CH', 'LI', 'NO', 'IS'].includes(state.passport)
  ) {
    lines.push(
      el('p', '', t('shortStay')),
      sourceRow(guide.references.visas),
      sourceRow(guide.references.area),
      sourceRow(guide.references.policy)
    );
  }
  if (state.code === 'GB' && kind === 'foreign') {
    const { eta } = guide.portals;
    if (eta.countries.includes(state.passport)) {
      lines.push(
        el('p', '', t('eta')),
        sourceRow({ ...eta, title: 'GOV.UK · ETA' })
      );
    }
    lines.push(sourceRow(guide.references.ukVisa));
  }
  return el('div', 'notice', ...lines);
}

function survey() {
  const entry = guide.entry.economies[state.code];
  if (state.type !== 'company' || !entry) {
    return null;
  }
  const rows = [];
  for (const [group, keys] of Object.entries(guide.rules)) {
    if (!group.startsWith('survey')) {
      continue;
    }
    const answers = keys.filter((key) => entry[key] !== null);
    if (answers.length) {
      rows.push(el('h3', '', t(group)));
    }
    for (const key of answers) {
      const value = entry[key];
      const answer =
        typeof value === 'number'
          ? new Intl.NumberFormat(state.language).format(value)
          : t(value ? 'yes' : 'no');
      rows.push(
        el('div', 'line', el('span', '', t(key)), el('strong', '', answer))
      );
    }
  }
  return details(
    t('survey'),
    [el('small', '', t('historical')), ...rows, sourceRow(guide.entry)],
    !profile
  );
}

function checklist() {
  const draft = !profile;
  const direct = entity.steps ?? [t(`${state.type}Plan`), t('filePlan')];
  const assisted = entity.assisted ?? [t('assistedPlan')];
  const steps = state.route === 'assisted' ? [...assisted, ...direct] : direct;
  const rows = [[t('prep'), eligibility()]];
  steps.forEach((text, index) => {
    const service = state.route === 'assisted' && index < assisted.length;
    const title = service
      ? 'adviser'
      : index === steps.length - 1
        ? 'submit'
        : 'documents';
    rows.push([
      t(title),
      el('p', '', local(text)),
      service
        ? button(t('compare'), () => setSection('providers'), 'text')
        : null,
    ]);
  });
  rows.push([t('next'), el('p', '', t('follow'))]);
  const progress = el('small', 'badge');
  const update = () => {
    progress.textContent = `${checked.size} / ${rows.length} ${t('done')}`;
  };
  update();
  const list = el('ol', 'steps');
  rows.forEach(([title, body, action], i) => {
    const step = button(
      String(i + 1),
      () => {
        if (checked.has(i)) {
          checked.delete(i);
        } else {
          checked.add(i);
        }
        paint();
        update();
      },
      'number'
    );
    function paint() {
      step.setAttribute('aria-pressed', String(checked.has(i)));
      step.setAttribute('aria-label', `${i + 1}. ${title}`);
      step.replaceChildren(checked.has(i) ? icon('check') : String(i + 1));
    }
    paint();
    list.append(
      el('li', '', step, el('div', '', el('h3', '', title), body, action))
    );
  });
  return el(
    'section',
    'card',
    setupControls(),
    el('div', 'title', el('h2', '', t('steps')), progress),
    draft
      ? el(
          'p',
          'notice',
          t(
            countries.get(state.code).authorities.length
              ? 'general'
              : 'restricted'
          )
        )
      : el('p', 'intro', entity.name),
    list,
    survey(),
    resources(
      [...(entity.sources ?? []), ...localSources(['business'])],
      profile?.collectedAt,
      draft
    ),
    ...directory()
  );
}

function nationality() {
  return guide.citizenship.find(({ code }) => code === state.code);
}

function visaDirectory() {
  const entry = guide.visas[state.code];
  if (!entry || (!entry.links.length && state.passport !== 'GB')) {
    return null;
  }
  const links = entry.links.map((url) =>
    el('li', '', link(new URL(url).hostname, url))
  );
  return details(
    t('visaLinks'),
    [
      el('small', '', t('referrals')),
      entry.unavailable ? el('small', 'warning', t('unavailable')) : null,
      el('ul', 'directory', ...links),
      sourceRow({ ...entry, title: t('fcdo') }),
    ],
    !profile || state.passport === 'GB'
  );
}

function migration() {
  const law = nationality();
  const path = profile?.migration ?? [
    { title: t('path'), detail: t('pathPlan'), sources: [] },
    { title: t('residence'), detail: t('residencePlan'), sources: [] },
  ];
  return el(
    'section',
    'card',
    el('h2', '', t('migration')),
    eligibility(),
    ...path.map((row) =>
      el(
        'article',
        '',
        el('h3', '', local(row.title)),
        el('p', '', local(row.detail)),
        resources(row.sources, profile?.collectedAt)
      )
    ),
    law
      ? el(
          'article',
          '',
          el('h3', '', t('constitution')),
          el('p', '', local(law.detail)),
          el('p', 'fine', t('amendments')),
          sourceRow(law)
        )
      : null,
    visaDirectory(),
    resources(localSources(['visa', 'citizenship']), null, true)
  );
}

function original(value, currency) {
  if (value === null || currency === state.currency) {
    return null;
  }
  return el(
    'small',
    '',
    `${t('original')} · ${money(value, currency)} ${currency}`
  );
}

function providerRow(offer, index) {
  const price =
    offer.price === null
      ? t('missing')
      : money(convertTo(offer.price, offer.currency));
  const action = button(
    t(selected === offer ? 'selected' : 'use'),
    () => {
      selected = offer;
      change('route', 'assisted');
      setSection('budget');
    },
    'small-button'
  );
  return el(
    'article',
    'offer',
    el(
      'div',
      'title',
      el('h3', '', `${index + 1}. ${offer.name}`),
      el('strong', '', price)
    ),
    el(
      'small',
      '',
      `${offer.legalName} · ${t(offer.includesFiling === null ? 'unknownFiling' : offer.includesFiling ? 'included' : 'extra')}`
    ),
    original(offer.price, offer.currency),
    offer.includesFiling === false &&
      entity.fee !== null &&
      offer.price !== null
      ? el(
          'small',
          '',
          `${t('combined')} · ${money(convertTo(offer.price, offer.currency) + convertTo(entity.fee, profile.currency))}`
        )
      : null,
    el('p', '', local(offer.note)),
    el('p', 'address', icon('destination'), offer.address),
    offer.registry ? sourceRow(offer.registry) : null,
    ...[...new Set([offer.addressUrl, offer.url])].map((url) => {
      const check = guide.checks[url];
      if (!check?.unavailable && !check?.changed) {
        return null;
      }
      return el(
        'small',
        'warning',
        t(url === offer.addressUrl ? 'evidence' : 'pricing'),
        ' · ',
        t(check.unavailable ? 'unavailable' : 'changed'),
        ' · ',
        date(check.checkedAt)
      );
    }),
    el(
      'div',
      'actions',
      link(t('evidence'), offer.addressUrl),
      link(t('pricing'), offer.url),
      action
    ),
    el('small', '', `${t('collected')} · ${date(offer.collectedAt)}`)
  );
}

function providers() {
  const excluded = guide.unverified.filter(
    ({ code, type }) => code === state.code && type === state.type
  );
  return el(
    'section',
    'card',
    setupControls(),
    el('h2', '', t('compare')),
    el('p', '', t(offers.length ? 'ranking' : 'noOffers')),
    ...offers.map(providerRow),
    ...excluded.map((offer) =>
      details(`${offer.name} · ${t('unverified')}`, [
        el('p', '', local(offer.note)),
        sourceRow({ ...offer, title: t('evidence'), url: offer.addressUrl }),
        offer.registry ? sourceRow(offer.registry) : null,
        sourceRow({ ...offer, title: t('pricing') }),
      ])
    ),
    button(t('edit'), () => setSection('budget'))
  );
}

function sources() {
  const seen = new Map();
  const add = (item, collectedAt) =>
    seen.set(item.url, sourceRow(item, collectedAt));
  for (const row of [
    ...(profile?.entities ?? []),
    ...(profile?.migration ?? []),
  ]) {
    row.sources.forEach((source) => add(source, profile.collectedAt));
  }
  for (const offer of [...guide.providers, ...guide.unverified].filter(
    ({ code }) => code === state.code
  )) {
    if (offer.registry) {
      add(offer.registry);
    }
    add({ ...offer, title: `${offer.name} · ${t('pricing')}` });
    add({
      ...offer,
      url: offer.addressUrl,
      title: `${offer.name} · ${t('evidence')}`,
    });
  }
  localSources(['business', 'visa', 'citizenship']).forEach((source) =>
    add(source)
  );
  if (guide.visas[state.code]) {
    add({ ...guide.visas[state.code], title: t('fcdo') });
  }
  if (nationality()) {
    add(nationality());
  }
  if (guide.entry.economies[state.code]) {
    add(guide.entry);
  }
  if (guide.rules.EU.includes(state.code)) {
    add(guide.references.mobility);
  }
  if (guide.rules.Schengen.includes(state.code)) {
    add(guide.references.area);
    add(guide.references.policy);
    add(guide.references.visas);
  }
  if (state.code === 'GB') {
    add(guide.references.ukVisa);
    add({ ...guide.portals.eta, title: 'GOV.UK · ETA' });
  }
  add({
    url: guide.portals.directory,
    title: 'UNCTAD · eRegulations',
    collectedAt: guide.portals.collectedAt,
  });
  add({ ...guide.rates, title: t('rates') });
  return el(
    'section',
    'card',
    el('h2', '', t('visited')),
    el('p', '', t('legal')),
    link(t('data'), './guide.json'),
    ...seen.values()
  );
}

function values() {
  const amounts = quote(
    profile,
    entity,
    state.route === 'assisted' ? selected : null,
    state.currency,
    guide.rates.rates
  );
  for (const [key, value] of Object.entries(data)) {
    amounts[key] =
      value === ''
        ? null
        : counts.includes(key)
          ? value
          : convertTo(value, 'EUR');
  }
  return amounts;
}

function updateSummary() {
  const summary = screen('#summary');
  const input = values();
  const keys = guide.rules.budget;
  const amounts = Object.fromEntries(keys.map((key) => [key, input[key] ?? 0]));
  let result;
  try {
    result = estimate(amounts);
  } catch {
    summary.replaceChildren(el('p', 'warning', t('invalid')));
    return;
  }
  const missing =
    input.filing === null ||
    (state.route === 'assisted' && input.agent === null) ||
    Boolean(input.nights) !== Boolean(input.accommodation) ||
    Boolean(input.days) !== Boolean(input.living);
  const rows = ['setup', 'travel', 'stay', 'other'].map((key) =>
    el(
      'div',
      'line',
      el('span', '', t(key === 'other' ? 'otherCost' : key)),
      el('strong', '', money(result[key]))
    )
  );
  const editing = state.section === 'budget';
  const edit = button(t(editing ? 'back' : 'edit'), () =>
    setSection(editing ? 'formation' : 'budget')
  );
  edit.append(icon('arrow'));
  const total = el(
    'div',
    'amount',
    money(result.total),
    el('small', '', state.currency)
  );
  total.setAttribute('aria-live', 'polite');
  summary.replaceChildren(
    el(
      'div',
      'card summary',
      el('h2', '', icon('budget'), t('estimate')),
      total,
      missing ? el('small', 'warning', t('partial')) : null,
      el('div', 'breakdown', ...rows),
      edit,
      el(
        'small',
        'rate',
        icon('clock'),
        link(t('rates'), guide.rates.url),
        new Intl.DateTimeFormat(state.language, {
          dateStyle: 'medium',
          timeZone: 'UTC',
        }).format(new Date(guide.rates.collectedAt))
      )
    ),
    el('p', 'fine', t('disclaimer'))
  );
}

function expenseField(key, initial) {
  const input = el('input', '');
  input.type = 'number';
  input.min = '0';
  input.step = counts.includes(key) ? '1' : 'any';
  input.name = key;
  input.inputMode = counts.includes(key) ? 'numeric' : 'decimal';
  input.placeholder = ['agent', 'filing'].includes(key) ? t('missing') : '0';
  if (initial !== null && initial !== undefined) {
    input.value = String(Number(initial.toFixed(2)));
  }
  input.oninput = () => {
    if (input.validity.badInput) {
      data[key] = NaN;
    } else if (!input.value) {
      data[key] = '';
    } else {
      data[key] = counts.includes(key)
        ? input.valueAsNumber
        : convertTo(input.valueAsNumber, state.currency, 'EUR');
    }
    updateSummary();
  };
  return el('label', 'expense', t(key === 'other' ? 'otherCost' : key), input);
}

function filingNote(offer) {
  return offer?.includesFiling === null
    ? t('unknownFiling')
    : offer?.includesFiling
      ? t('included')
      : local(entity.feeNote);
}

function budget() {
  const amounts = values();
  const offer = state.route === 'assisted' && selected;
  const fields = guide.rules.budget.filter(
    (key) => key !== 'filing' || !offer?.includesFiling
  );
  return el(
    'section',
    'card',
    el('h2', '', `${t('budget')} · ${state.currency}`),
    el('p', '', t('help')),
    el(
      'div',
      'notice',
      el('strong', '', entity.name ?? t(state.type)),
      el('p', '', filingNote(offer) ?? t('general')),
      entity.feeCollectedAt && !offer?.includesFiling
        ? el('small', '', t('filing'), ' · ', date(entity.feeCollectedAt))
        : null,
      !offer?.includesFiling && offer?.includesFiling !== null && profile
        ? original(entity.fee, profile.currency)
        : null,
      offer
        ? el(
            'p',
            '',
            link(offer.name, offer.url),
            ' · ',
            local(offer.note),
            original(offer.price, offer.currency)
          )
        : null,
      button(t('compare'), () => setSection('providers'), 'text')
    ),
    el(
      'div',
      'expenses',
      ...fields.map((key) => expenseField(key, amounts[key]))
    ),
    el(
      'div',
      'actions',
      button(
        t('reset'),
        () => {
          data = {};
          selected = null;
          change('route', 'direct');
        },
        'text'
      ),
      button(t('print'), () => window.print(), 'small-button')
    ),
    sourceRow({ ...guide.rates, title: t('rates') })
  );
}

function render() {
  profile = guide.profiles[state.code];
  entity = profile?.entities.find(({ type }) => type === state.type) ?? {
    type: state.type,
    fee: null,
  };
  offers = rankOffers(
    guide.providers,
    profile ?? { code: state.code, currency: state.currency },
    entity,
    guide.rates.rates
  );
  header();
  const panels = {
    formation: checklist,
    migration,
    providers,
    budget,
    sources,
  };
  screen('#panel').replaceChildren(panels[state.section]());
  updateSummary();
  const base = 'https://github.com/konard/international-business-guide';
  screen('footer').replaceChildren(
    el('span', '', t('privacy')),
    state.language === 'es' ? t('sourceNote') : null,
    link(t('code'), base),
    link(t('license'), `${base}/blob/main/LICENSE`)
  );
}

fetch('./guide.json')
  .then((response) => response.json())
  .then(start)
  .catch((error) => {
    screen('#loading').hidden = false;
    screen('#loading').textContent =
      'The guide could not load. Reload this page to try again.';
    console.error(error);
  });
