import { isOffensiveName, maskText } from '../src/social/offensive';

const X = '••••';

test.each([
  ['eres un subnormal', `eres un ${X}`],
  ['vaya MARICÓN.', `vaya ${X}.`],
  ['m4ric0n!!', `${X}!!`],
  ['maricoooon', X],
  ['hijo de puta', `${X} ${X} ${X}`],
  ['me cago en tu puta madre, tío', `me cago en ${X} ${X} ${X}, tío`],
  ['kys noob', `${X} noob`],
  ['you f@ggot', `you ${X}`],
  ['go kill yourself', `go ${X} ${X}`],
])('covers %p', (text, shown) => { expect(maskText(text)).toBe(shown); });

test.each([
  'la computadora va lenta', 'disputa el partido', 'joder, qué bueno', 'es la hostia', 'this shit is fucking great',
  'El Níger es un río', 'grape soda', 'de puta madre', 'es una puta maravilla', 'el puto amo',
  'el juego va retrasado hasta marzo', 'un zorro y una zorra', 'Maine Coon', 'mongol total war', '', '  \n ',
])('leaves %p alone', (text) => { expect(maskText(text)).toBe(text); });

test('keeps the rest of the text exactly as it was', () => {
  expect(maskText('Hola:\n\n  «subnormal»  🙂 ñandú')).toBe(`Hola:\n\n  «${X}»  🙂 ñandú`);
});

test('a name is refused when it has one of those words, whole or inside', () => {
  for (const n of ['subnormal', 'el_subnormal', 'subnormal99', 'xxsubnormalxx', 'sub_normal', 'm4ricon', 'la_puta']) expect(isOffensiveName(n)).toBe(true);
  for (const n of ['computadora', 'disputa99', 'ana', 'juan_perez', 'zorro', 'diputado', 'putter', 'spicy_ana', 'fagundes', 'cuntis']) expect(isOffensiveName(n)).toBe(false);
});
