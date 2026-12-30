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
import {
  createElement as h,
  Fragment,
  useState,
  useRef,
  useEffect,
  useMemo,
} from 'react';
import { createRoot } from 'react-dom/client';
import { decode, encodeLine } from 'lino-objects-codec';
import { translator } from './messages.js';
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
  return h(
    'svg',
    { viewBox: '0 0 24 24', 'aria-hidden': true },
    h('path', { d: icons[name] })
  );
}

function el(tag, className, ...children) {
  return h(tag, { className }, ...children);
}

function button(label, onClick, className = 'button', suffix = null) {
  return h('button', { className, type: 'button', onClick }, label, suffix);
}

function link(label, href) {
  return h(
    'a',
    { href, target: '_blank', rel: 'noopener noreferrer' },
    label,
    icon('external')
  );
}

function readPreferences() {
  try {
    const notation = localStorage.getItem('atlas');
    return (notation && decode({ notation })) || {};
  } catch {
    return {};
  }
}

function savePreferences(code, language, currency, passport) {
  document.documentElement.lang = language;
  try {
    localStorage.setItem(
      'atlas',
      encodeLine({ obj: { code, language, currency, passport } })
    );
  } catch {
    // Storage is optional in private browsing.
  }
}

function initialState(guide, countries) {
  const settings = readPreferences();
  const state = {
    section: 'formation',
    authorities: '',
    forms: '',
    type: 'company',
    route: 'direct',
    checked: new Set(),
    selected: null,
    data: {},
    reset: 0,
  };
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

  return state;
}

function change(state, key, value, offer) {
  const next = { ...state, [key]: value };
  if (key === 'code' || key === 'type') {
    next.checked = new Set();
    next.selected = null;
    next.authorities = '';
    next.forms = '';
    next.data = {};
    if (key === 'code') {
      next.type = 'company';
    }
  }
  if (key === 'authorities' || key === 'forms') {
    next.checked = new Set();
    next.data = { ...state.data };
    delete next.data.agent;
    delete next.data.filing;
  }
  if (key === 'passport') {
    next.checked = new Set(state.checked);
    next.checked.delete(0);
  }
  if (key === 'route') {
    next.data = { ...state.data };
    delete next.data.agent;
    delete next.data.filing;
    next.checked = new Set();
    if (offer) {
      next.selected = offer;
      next.section = 'budget';
    }
  }
  if (key === 'reset') {
    next.reset = state.reset + 1;
    next.route = 'direct';
    next.selected = null;
    next.data = {};
    next.checked = new Set();
  }
  return next;
}

const sections = ['formation', 'migration', 'providers', 'budget', 'sources'];
const flag = (code) =>
  String.fromCodePoint(...[...code].map((c) => c.charCodeAt(0) + 127397));

function formatting(guide, state) {
  const t = translator(guide.messages, state.language);
  const local = (text) =>
    state.language === 'es' ? (guide.es[text] ?? text) : text;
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

  return { t, local, money, convertTo, date };
}

function select({ state, update }, key, label, options, current, prefix) {
  const option = ([value, name]) => h('option', { key: value, value }, name);
  return el(
    'label',
    'picker',
    prefix,
    el('span', 'value', current),
    icon('chevron'),
    h(
      'select',
      {
        id: key,
        'aria-label': label,
        value: state[key],
        onChange: (event) => update(key, event.target.value),
      },
      options.map(([id, value]) =>
        Array.isArray(value)
          ? h('optgroup', { label: id, key: id }, value.map(option))
          : option([id, value])
      )
    )
  );
}

function Header(ctx) {
  const { guide, state, countries, profile, t, setSection } = ctx;
  const locations = new Intl.DisplayNames(state.language, { type: 'region' });
  const choices = [...countries.keys()]
    .map((key) => [key, locations.of(key)])
    .sort((a, b) => a[1].localeCompare(b[1], state.language));
  const currencies = new Intl.DisplayNames(state.language, {
    type: 'currency',
  });
  const currencyOptions = Object.keys(guide.rates.rates)
    .sort()
    .map((code) => [code, `${code} · ${currencies.of(code)}`]);

  const preferences = h(
    'div',
    { id: 'preferences' },
    select(
      ctx,
      'passport',
      t('passport'),
      [['', t('choose')], ...choices],
      state.passport
        ? `${flag(state.passport)} ${state.passport}`
        : t('passport'),
      icon('passport')
    ),
    select(
      ctx,
      'currency',
      t('currency'),
      currencyOptions,
      state.currency,
      icon('currency')
    ),
    select(
      ctx,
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

  const groups = [
    [t('detailed'), choices.filter(([id]) => guide.profiles[id])],
    [t('all'), choices.filter(([id]) => !guide.profiles[id])],
  ];
  const destination = h(
    'section',
    { id: 'destination', className: state.code === 'GB' ? 'london' : 'global' },
    el('div', 'eyebrow', icon('destination'), t('destination')),
    el(
      'h1',
      '',
      select(
        ctx,
        'code',
        t('destination'),
        groups,
        locations.of(state.code),
        el('span', 'flag', flag(state.code))
      )
    ),
    el('p', '', t(profile ? 'profile' : 'directory'))
  );

  const navigation = h(
    'nav',
    { id: 'sections', 'aria-label': t('profile') },
    sections.map((key) =>
      h(
        'button',
        {
          key,
          type: 'button',
          className: 'tab',
          onClick: () => setSection(key),
          'aria-current': state.section === key ? 'page' : undefined,
        },
        icon(key),
        t(key)
      )
    )
  );
  const brand = h(
    'a',
    { className: 'brand', href: './' },
    h('img', { src: './atlas.svg', width: 37, height: 37, alt: '' }),
    'Business Atlas'
  );
  return h(
    Fragment,
    null,
    h('header', null, el('div', 'wrap bar', brand, preferences)),
    el('div', 'wrap', destination, navigation)
  );
}

function details(title, nodes, open = false) {
  return h('details', { open }, el('summary', '', title), ...nodes);
}

function sourceTools({ guide, state, countries, t, date }) {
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
    if (kinds.includes('visa') && state.passport === 'US') {
      const chapter = guide.travel.find((record) => record.code === state.code);
      if (chapter) {
        rows.push({ ...chapter, title: t('usTravel') });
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

  return { sourceRow, localSources, resources };
}

const directorySections = [
  ['authority', 'authorities', 'registration-authorities'],
  ['forms', 'forms', 'entity-legal-forms'],
];

function recordTitle({ name, jurisdiction }) {
  return jurisdiction ? `${name} · ${jurisdiction}` : name;
}

function recordLinks(item, base) {
  const title = recordTitle(item);
  return el(
    'span',
    '',
    item.url ? link(title, item.url) : title,
    ' ',
    link(
      item.code,
      `https://api.gleif.org/api/v1/${base}/${encodeURIComponent(item.code)}`
    )
  );
}

function directory({ countries, state, t }) {
  const destination = countries.get(state.code);
  return directorySections.flatMap(([key, field, base]) => {
    const items = destination[field];
    return items.length
      ? [
          details(`${t(key)} (${items.length})`, [
            el('small', '', t('indexed')),
            el(
              'ul',
              'directory',
              ...items.map((item) => el('li', '', recordLinks(item, base)))
            ),
          ]),
        ]
      : [];
  });
}

// GLEIF can have several names for the same legal form. Keep its exact
// jurisdiction and displayed name together throughout this visit.
function RegistryPlan(ctx) {
  const { countries, state, t } = ctx;
  const destination = countries.get(state.code);
  return el(
    'div',
    'registry-plan',
    el('p', '', t('directoryHint')),
    ...directorySections.map(([, field, base]) => {
      const rows = destination[field];
      if (!rows.length) {
        return null;
      }
      const chosen = rows[state[field]];
      const label = t(field === 'forms' ? 'formChoice' : 'authorityChoice');
      const options = [
        ['', t('unresolved')],
        ...rows.map((item, i) => [String(i), recordTitle(item)]),
      ];
      return el(
        'div',
        'field',
        el('small', '', label),
        select(
          ctx,
          field,
          label,
          options,
          chosen ? chosen.name : t('unresolved'),
          icon('formation')
        ),
        chosen ? recordLinks(chosen, base) : null
      );
    })
  );
}

function SelectedRecords({ countries, state }) {
  const destination = countries.get(state.code);
  return h(
    Fragment,
    null,
    ...directorySections.map(([, field, base]) => {
      const item = destination[field][state[field]];
      return item ? el('p', '', recordLinks(item, base)) : null;
    })
  );
}

function SetupControls(ctx) {
  const { profile, state, update, t, guide } = ctx;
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

  const entitySelector = el(
    'div',
    'field',
    el('small', '', t('type')),
    select(ctx, 'type', t('type'), options, t(state.type), icon('formation'))
  );
  const routes = guide.rules.routes.map((key) =>
    h(
      'button',
      {
        key,
        className: 'segment',
        type: 'button',
        'aria-pressed': state.route === key,
        onClick: () => {
          if (state.route !== key) {
            update('route', key);
          }
        },
      },
      icon(key === 'direct' ? 'direct' : 'providers'),
      t(key)
    )
  );
  return el(
    'div',
    'controls',
    entitySelector,
    state.section === 'formation'
      ? el(
          'div',
          'field',
          el('small', '', t('route')),
          el('div', 'segments', ...routes)
        )
      : null
  );
}

function Eligibility({ state, guide, t, sourceRow }) {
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
    const rule = guide.schengen.rules[state.passport];
    if (rule) {
      lines.push(el('p', '', t(rule)));
    }
    lines.push(
      el('p', '', t('shortStay')),
      sourceRow(guide.schengen),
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

function Survey({ guide, state, t, profile, sourceRow, costsOnly }) {
  const entry = guide.entry.economies[state.code];
  if (state.type !== 'company' || !entry) {
    return null;
  }
  const rows = [];
  for (const [group, keys] of Object.entries(guide.rules)) {
    if (!group.startsWith('survey') || (costsOnly && group !== 'surveyCosts')) {
      continue;
    }
    const answers = keys.filter((key) => entry[key] !== null);
    if (answers.length && !costsOnly) {
      rows.push(el('h3', '', t(group)));
    }
    if (group === 'surveyCosts') {
      rows.push(el('small', '', t('costContext')));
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
    t(costsOnly ? 'surveyCosts' : 'survey'),
    [
      el('small', '', t('historical')),
      ...rows,
      sourceRow(guide.entry),
      sourceRow(guide.references.methodology),
    ],
    !profile && !costsOnly
  );
}

function registryQuestions({ guide, state, t, sourceRow }) {
  const survey = guide.entry.economies[state.code];
  if (state.type !== 'company' || !survey) {
    return null;
  }
  const questions = guide.rules.registryQuestions
    .filter((key) => survey[key] === true)
    .map((key) => t(`${key}Check`));
  if (survey.standard === false || survey.universal === false) {
    questions.unshift(t('agentCheck'));
  }
  if (!questions.length) {
    return null;
  }
  return [
    t('confirmEntry'),
    el(
      'div',
      '',
      ...questions.map((question) => el('p', '', question)),
      sourceRow(guide.entry)
    ),
  ];
}

function marketSource({ office, t }) {
  return { ...office, title: `${t('marketGuide')} · ${office.published}` };
}

function CommercialGuide(ctx) {
  const { office, state, profile, t, sourceRow } = ctx;
  if (!office || !['company', 'other'].includes(state.type)) {
    return null;
  }
  return details(
    t('marketSteps'),
    [
      el('p', '', office[state.language]),
      el('small', '', t('marketScope')),
      sourceRow(marketSource(ctx)),
    ],
    !profile
  );
}

function Checklist(ctx) {
  const {
    state,
    t,
    entity,
    profile,
    countries,
    setSection,
    update,
    local,
    resources,
    localSources,
  } = ctx;
  const { checked } = state;
  const draft = !profile;
  const direct = entity.steps ?? ctx.guide.rules[`${state.type}Steps`].map(t);
  const assisted = entity.assisted ?? ctx.guide.rules.agentSteps.map(t);
  const steps = state.route === 'assisted' ? [...assisted, ...direct] : direct;
  const rows = [[t('prep'), h(Eligibility, ctx)]];
  if (draft && countries.get(state.code).authorities.length) {
    rows.push([t('localPlan'), h(RegistryPlan, ctx)]);
  }
  const questions = draft && registryQuestions(ctx);
  if (questions) {
    rows.push(questions);
  }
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

  const progress = el(
    'small',
    'badge',
    `${checked.size} / ${rows.length} ${t('done')}`
  );
  const list = el(
    'ol',
    'steps',
    ...rows.map(([title, body, action], i) => {
      const step = h(
        'button',
        {
          type: 'button',
          className: 'number',
          'aria-pressed': checked.has(i),
          'aria-label': `${i + 1}. ${title}`,
          onClick: () => {
            const toggled = new Set(checked);
            if (toggled.has(i)) {
              toggled.delete(i);
            } else {
              toggled.add(i);
            }
            update('checked', toggled);
          },
        },
        checked.has(i) ? icon('check') : String(i + 1)
      );
      return el(
        'li',
        '',
        step,
        el('div', '', el('h3', '', title), body, action)
      );
    })
  );
  return el(
    'section',
    'card',
    h(SetupControls, ctx),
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
    h(CommercialGuide, ctx),
    h(Survey, ctx),
    resources(
      [...(entity.sources ?? []), ...localSources(['business'])],
      profile?.collectedAt,
      draft
    ),
    ...directory(ctx)
  );
}

function VisaDirectory({ guide, state, t, sourceRow, profile }) {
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

function Migration(ctx) {
  const { profile, law, t, local, resources, sourceRow, localSources } = ctx;
  const path = profile?.migration ?? [
    { title: t('path'), detail: t('pathPlan'), sources: [] },
    { title: t('residence'), detail: t('residencePlan'), sources: [] },
  ];
  return el(
    'section',
    'card',
    el('h2', '', t('migration')),
    h(Eligibility, ctx),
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
    h(VisaDirectory, ctx),
    resources(localSources(['visa', 'citizenship']), null, true)
  );
}

function original({ state, t, money }, value, currency) {
  if (value === null || currency === state.currency) {
    return null;
  }
  return el(
    'small',
    '',
    `${t('original')} · ${money(value, currency)} ${currency}`
  );
}

function providerRow(ctx, offer, index) {
  const {
    guide,
    t,
    selected,
    update,
    entity,
    profile,
    local,
    money,
    convertTo,
    date,
    sourceRow,
  } = ctx;
  const price =
    offer.price === null
      ? t('missing')
      : money(convertTo(offer.price, offer.currency));
  const action = button(
    t(selected === offer ? 'selected' : 'use'),

    () => update('route', 'assisted', offer),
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
    original(ctx, offer.price, offer.currency),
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
    el('small', '', t(offer.registry ? 'matchedOffice' : 'publishedOffice')),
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

function Providers(ctx) {
  const { guide, state, t, local, sourceRow, setSection, offers } = ctx;
  const excluded = guide.unverified.filter(
    ({ code, type }) => code === state.code && type === state.type
  );
  return el(
    'section',
    'card',
    h(SetupControls, ctx),
    el('h2', '', t('compare')),
    el('p', '', t(offers.length ? 'ranking' : 'noOffers')),
    ...offers.map((offer, index) => providerRow(ctx, offer, index)),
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

function Sources(ctx) {
  const { guide, state, profile, sourceRow, t, localSources, law, office } =
    ctx;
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
  if (office) {
    add(marketSource(ctx));
  }
  if (guide.visas[state.code]) {
    add({ ...guide.visas[state.code], title: t('fcdo') });
  }
  if (law) {
    add(law);
  }
  if (guide.entry.economies[state.code]) {
    add(guide.entry);
    add(guide.references.methodology);
  }
  if (guide.rules.EU.includes(state.code)) {
    add(guide.references.mobility);
  }
  if (guide.rules.Schengen.includes(state.code)) {
    add(guide.schengen);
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
    h(
      'a',
      { href: './guide.lino', download: 'guide.lino' },
      t('data'),
      icon('external')
    ),
    ...seen.values()
  );
}

function values({ profile, entity, state, selected, guide, convertTo }) {
  const { data } = state;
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

function Summary(ctx) {
  const { guide, state, t, money, setSection } = ctx;
  const input = values(ctx);
  const keys = guide.rules.budget;
  const amounts = Object.fromEntries(keys.map((key) => [key, input[key] ?? 0]));
  let result;
  try {
    result = estimate(amounts);
  } catch {
    return el('p', 'warning', t('invalid'));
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

  const edit = button(
    t(editing ? 'back' : 'edit'),
    () => setSection(editing ? 'formation' : 'budget'),
    'button',
    icon('arrow')
  );
  const total = h(
    'div',
    { className: 'amount', 'aria-live': 'polite' },
    money(result.total),
    el('small', '', state.currency)
  );
  return h(
    Fragment,
    null,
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

function expenseField({ t, state, update, convertTo }, key, initial) {
  const count = counts.includes(key);
  const onInput = ({ currentTarget: input }) => {
    const amount = input.validity.badInput
      ? NaN
      : !input.value
        ? ''
        : count
          ? input.valueAsNumber
          : convertTo(input.valueAsNumber, state.currency, 'EUR');
    update('data', { ...state.data, [key]: amount });
  };
  const input = h('input', {
    key: `${key}-${state.code}-${state.currency}-${state.type}-${state.reset}`,
    type: 'number',
    min: '0',
    step: count ? '1' : 'any',
    name: key,
    inputMode: count ? 'numeric' : 'decimal',
    placeholder: ['agent', 'filing'].includes(key) ? t('missing') : '0',
    defaultValue: Number.isFinite(initial) ? Number(initial.toFixed(2)) : '',
    onInput,
  });
  return el('label', 'expense', t(key === 'other' ? 'otherCost' : key), input);
}

function filingNote({ t, local, entity }, offer) {
  return offer?.includesFiling === null
    ? t('unknownFiling')
    : offer?.includesFiling
      ? t('included')
      : local(entity.feeNote);
}

function Budget(ctx) {
  const {
    state,
    t,
    selected,
    guide,
    entity,
    profile,
    local,
    setSection,
    sourceRow,
    update,
    date,
  } = ctx;
  const amounts = values(ctx);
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
      h(SelectedRecords, ctx),
      el('p', '', filingNote(ctx, offer) ?? t('general')),
      entity.feeCollectedAt && !offer?.includesFiling
        ? el('small', '', t('filing'), ' · ', date(entity.feeCollectedAt))
        : null,
      !offer?.includesFiling && offer?.includesFiling !== null && profile
        ? original(ctx, entity.fee, profile.currency)
        : null,
      offer
        ? el(
            'p',
            '',
            link(offer.name, offer.url),
            ' · ',
            local(offer.note),
            original(ctx, offer.price, offer.currency)
          )
        : null,
      button(t('compare'), () => setSection('providers'), 'text')
    ),
    h(Survey, { ...ctx, costsOnly: true }),
    el(
      'div',
      'expenses',
      ...fields.map((key) => expenseField(ctx, key, amounts[key]))
    ),

    el(
      'div',
      'actions',
      button(t('reset'), () => update('reset'), 'text'),
      button(t('print'), () => window.print(), 'small-button')
    ),
    sourceRow({ ...guide.rates, title: t('rates') })
  );
}

const panels = {
  formation: Checklist,
  migration: Migration,
  providers: Providers,
  budget: Budget,
  sources: Sources,
};

function Atlas({ guide }) {
  const countries = useMemo(
    () => new Map(guide.world.map((item) => [item.code, item])),
    [guide]
  );
  const [state, setState] = useState(() => initialState(guide, countries));
  const { code, language, currency, passport, section, selected } = state;
  const update = (key, value, offer) =>
    setState((previous) => change(previous, key, value, offer));
  const setSection = (key) => update('section', key);
  const lastSection = useRef(section);
  useEffect(
    () => savePreferences(code, language, currency, passport),
    [code, language, currency, passport]
  );
  useEffect(() => {
    if (lastSection.current !== section) {
      screen('#sections').scrollIntoView({ block: 'nearest' });
      screen('#sections [aria-current]').focus({ preventScroll: true });
      lastSection.current = section;
    }
  }, [section]);
  const format = useMemo(
    () => formatting(guide, { language, currency }),
    [guide, language, currency]
  );
  const { t } = format;
  const profile = guide.profiles[state.code];
  const entity = profile?.entities.find(({ type }) => type === state.type) ?? {
    type: state.type,
    fee: null,
  };
  const offers = rankOffers(
    guide.providers,
    profile ?? { code: state.code, currency: state.currency },
    entity,
    guide.rates.rates
  );

  const law = guide.citizenship.find((item) => item.code === code);
  const ctx = {
    guide,
    countries,
    state,
    profile,
    entity,
    offers,
    selected,
    law,
    office: guide.offices.find((item) => item.code === code),
    setSection,
    update,
    ...format,
  };
  Object.assign(ctx, sourceTools(ctx));
  const base = 'https://github.com/konard/international-business-guide';
  return h(
    Fragment,
    null,
    h(Header, ctx),
    el(
      'main',
      'wrap',
      el(
        'div',
        'layout',
        h('div', { id: 'panel' }, h(panels[section], ctx)),
        h('aside', { id: 'summary' }, h(Summary, ctx))
      )
    ),
    el(
      'footer',
      'wrap',
      el('span', '', t('privacy')),
      language === 'es' ? t('sourceNote') : null,
      link(t('code'), base),
      link(t('license'), `${base}/blob/main/LICENSE`)
    )
  );
}

async function start() {
  const response = await fetch('./guide.lino');
  if (!response.ok) {
    throw new Error(`Guide returned ${response.status}`);
  }
  const guide = decode({ notation: await response.text() });
  createRoot(screen('#root')).render(h(Atlas, { guide }));
}

start().catch((error) => {
  screen('#loading').textContent =
    'The guide could not load. Reload this page to try again.';
  console.error(error);
});
