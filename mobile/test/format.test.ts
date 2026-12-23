import { formatCount, formatMoney } from '../src/format';

test('formatMoney writes each currency as in its own country, whatever the language of the phone', () => {
  expect(formatMoney(1999, 'USD')).toBe('$19.99');
  expect(formatMoney(1999, 'GBP')).toBe('£19.99');
  expect(formatMoney(1999, 'EUR')).toMatch(/^19,99\s€$/);
  expect(formatMoney(1999, 'PLN')).toMatch(/^19,99\szł$/);
  expect(formatMoney(1999, 'BRL')).toMatch(/^R\$\s19,99$/);
  expect(formatMoney(120000, 'JPY')).toMatch(/^[¥￥]1,200$/);
});

test('formatMoney does not fail with an unknown or missing currency', () => {
  expect(formatMoney(1999, '')).toBe('19.99');
  expect(formatMoney(1999, 'EURO')).toBe('EURO 19.99');
});

test('formatCount shortens counts per language', () => {
  expect(formatCount(0, 'en')).toBe('0');
  expect(formatCount(0, 'es')).toBe('0');
  expect(formatCount(999, 'en')).toBe('999');
  expect(formatCount(1234, 'en')).toBe('1.2K');
  expect(formatCount(1234, 'es')).toBe('1,2 K');
  expect(formatCount(3_400_000, 'en')).toBe('3.4M');
  expect(formatCount(3_400_000, 'es')).toBe('3,4 M');
  expect(formatCount(1000, 'en')).toBe('1K');
});
