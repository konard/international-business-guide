import { createI18n } from 'lino-i18n/browser';

export function translator(locales, language) {
  const messages = createI18n({
    locales,
    defaultLocale: language,
    fallback: ['en'],
  });
  return (key) => messages.t(key);
}
