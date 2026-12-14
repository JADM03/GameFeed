import { formatCount, formatMoney } from '../src/format';

test('formatMoney', () => {
  expect(formatMoney(1999, 'USD', 'en-US')).toBe('$19.99');
  expect(formatMoney(500, 'EUR', 'es-ES')).toMatch(/5,00\s?€/);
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
