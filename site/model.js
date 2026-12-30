export function languagePreference(languages) {
  for (const tag of languages) {
    const language = tag.split('-')[0].toLowerCase();
    if (['en', 'es'].includes(language)) {
      return language;
    }
  }
  return 'en';
}

export function convert(amount, from, to, rates) {
  if (!rates[from] || !rates[to]) {
    throw new RangeError('Missing exchange rate');
  }
  return (amount / rates[from]) * rates[to];
}

export function rankOffers(offers, profile, entity, rates) {
  const total = (offer) =>
    offer.price === null || offer.includesFiling === null
      ? Infinity
      : convert(offer.price, offer.currency, profile.currency, rates) +
        (offer.includesFiling ? 0 : (entity.fee ?? 0));
  return offers
    .filter(
      (offer) =>
        offer.address &&
        offer.code === profile.code &&
        offer.type === entity.type
    )
    .sort((a, b) => total(a) - total(b) || a.name.localeCompare(b.name))
    .slice(0, 10);
}

export function quote(profile, entity, offer, currency, rates) {
  return {
    filing: offer?.includesFiling
      ? 0
      : entity.fee === null || offer?.includesFiling === null
        ? null
        : convert(entity.fee, profile.currency, currency, rates),
    agent:
      offer && offer.price !== null
        ? convert(offer.price, offer.currency, currency, rates)
        : null,
  };
}

export const counts = ['days', 'nights'];

export function estimate(budget) {
  for (const [key, amount] of Object.entries(budget)) {
    if (
      !Number.isFinite(amount) ||
      amount < 0 ||
      (counts.includes(key) && !Number.isInteger(amount))
    ) {
      throw new RangeError(key);
    }
  }
  const setup =
    budget.filing +
    budget.agent +
    budget.translation +
    budget.address +
    budget.tax;
  const travel =
    budget.outbound +
    budget.inbound +
    budget.transport +
    budget.visa +
    budget.insurance;
  const stay =
    budget.accommodation * budget.nights + budget.living * budget.days;
  const total = setup + travel + stay + budget.other;
  if (!Number.isFinite(total)) {
    throw new RangeError('total');
  }
  return { setup, travel, stay, other: budget.other, total };
}

export function passportRoute(passport, destination, eu) {
  if (!passport) {
    return 'choose';
  }
  if (passport === destination) {
    return 'national';
  }
  if (eu.includes(passport) && eu.includes(destination)) {
    return 'freeMovement';
  }
  return 'foreign';
}
