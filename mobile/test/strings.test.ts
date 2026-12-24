import { detectLanguage, en, es, stringsFor } from '../src/i18n/strings';

test('es has exactly the same keys as en', () => {
  const keys = (o: object): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v).map((s) => `${k}.${s}`) : [k]));
  expect(keys(es).sort()).toEqual(keys(en).sort());
});

test('functions take the same input in both languages', () => {
  expect(en.reviews(5)).toBe('5 reviews');
  expect(es.reviews(5)).toBe('5 reseñas');
  expect(en.reviews(289325, 97)).toBe('97% positive · 289,325 reviews');
  expect(es.reviews(289325, 97)).toBe('97\u00a0% positivas · 289.325 reseñas');
});

test('stringsFor picks the language', () => {
  expect(stringsFor('es')).toBe(es);
  expect(stringsFor('en')).toBe(en);
});

test('detectLanguage', () => {
  expect(detectLanguage('es')).toBe('es'); expect(detectLanguage('ES')).toBe('es');
  expect(detectLanguage('en')).toBe('en'); expect(detectLanguage('fr')).toBe('en'); expect(detectLanguage(null)).toBe('en');
});

test('the empty cart does not suggest a double tap, which gives a like', () => {
  expect(en.cartEmptyHint).not.toMatch(/double tap/i);
  expect(es.cartEmptyHint).not.toMatch(/dos veces|doble/i);
});

test('genres are translated for display only, and an unknown one stays as it is', () => {
  expect(en.genre('RPG')).toBe('RPG');
  expect(es.genre('RPG')).toBe('Rol');
  expect(es.genre('Massively Multiplayer')).toBe('Multijugador masivo');
  expect(es.genre('Something New')).toBe('Something New');
});
