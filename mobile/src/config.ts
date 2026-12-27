const PAGES_URL = 'https://jadm03.github.io/GameFeed';

export const DATA_BASE_URL = `${PAGES_URL}/public`;

export const privacyUrl = (language: 'en' | 'es') => `${PAGES_URL}/${language === 'es' ? 'es/' : ''}privacy/`;
