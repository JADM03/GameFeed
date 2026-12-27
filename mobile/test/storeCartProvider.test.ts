import { decideNavigation, steamGuided } from '../src/store/storeCartProvider';

test('the Steam provider is guided and builds store URLs', () => {
  expect(steamGuided.gamePageUrl(730)).toBe('https://store.steampowered.com/app/730/');
  expect(steamGuided.cartUrl()).toBe('https://store.steampowered.com/cart/');
});

test('only Steam https hosts are allowed inside the in-app browser', () => {
  expect(steamGuided.isAllowedUrl('https://store.steampowered.com/app/1/')).toBe(true);
  expect(steamGuided.isAllowedUrl('https://login.steampowered.com/')).toBe(true);
  expect(steamGuided.isAllowedUrl('https://steamcommunity.com/login')).toBe(true);
  expect(steamGuided.isAllowedUrl('https://shared.fastly.steamstatic.com/x.png')).toBe(true);
  expect(steamGuided.isAllowedUrl('http://store.steampowered.com/')).toBe(false);
  expect(steamGuided.isAllowedUrl('https://evil.com/?store.steampowered.com')).toBe(false);
  expect(steamGuided.isAllowedUrl('https://store.steampowered.com.evil.com/')).toBe(false);
  expect(steamGuided.isAllowedUrl('https://evilsteampowered.com/')).toBe(false);
  expect(steamGuided.isAllowedUrl('https://user@evil.com/store.steampowered.com')).toBe(false);
  expect(steamGuided.isAllowedUrl('javascript:alert(1)')).toBe(false);
  expect(steamGuided.isAllowedUrl('not a url')).toBe(false);
});

test('navigation decisions: frames load, outside pages go to the browser only over http(s)', () => {
  expect(decideNavigation({ url: 'https://evil.com/frame', isTopFrame: false }, steamGuided)).toEqual({ allow: true, openExternally: false });
  expect(decideNavigation({ url: 'about:blank', isTopFrame: false }, steamGuided)).toEqual({ allow: true, openExternally: false });
  expect(decideNavigation({ url: 'https://store.steampowered.com/cart/', isTopFrame: true }, steamGuided)).toEqual({ allow: true, openExternally: false });
  expect(decideNavigation({ url: 'https://store.steampowered.com/cart/' }, steamGuided)).toEqual({ allow: true, openExternally: false });
  expect(decideNavigation({ url: 'https://evil.com', isTopFrame: true }, steamGuided)).toEqual({ allow: false, openExternally: true });
  expect(decideNavigation({ url: 'http://evil.com' }, steamGuided)).toEqual({ allow: false, openExternally: true });
  for (const url of ['gamefeed://x', 'intent://x', 'steam://run/1', 'javascript:alert(1)', 'data:text/html,x', 'not a url']) {
    expect(decideNavigation({ url, isTopFrame: true }, steamGuided)).toEqual({ allow: false, openExternally: false });
  }
});
