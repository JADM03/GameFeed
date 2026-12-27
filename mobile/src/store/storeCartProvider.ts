/** A store the cart can be taken to. 'guided' walks the user through the store's own pages. */
export interface StoreCartProvider {
  readonly name: string;
  readonly mode: 'guided' | 'direct';
  gamePageUrl(appid: number): string;
  cartUrl(): string;
  isAllowedUrl(url: string): boolean;
}

const STEAM_DOMAINS = ['steampowered.com', 'steamcommunity.com', 'steamstatic.com'];

function isSteamHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return STEAM_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
}

export const steamGuided: StoreCartProvider = {
  name: 'Steam',
  mode: 'guided',
  gamePageUrl: (appid) => `https://store.steampowered.com/app/${appid}/`,
  cartUrl: () => 'https://store.steampowered.com/cart/',
  isAllowedUrl(url) {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return false;
    }
    return parsed.protocol === 'https:' && parsed.username === '' && parsed.password === '' && isSteamHost(parsed.hostname);
  },
};

interface NavigationDecision { allow: boolean; openExternally: boolean }

/**
 * What the in-app browser does with a navigation. Frames inside a page (payment, captcha, video) load as
 * part of the store's page. A top-level page outside the store is blocked; only http(s) links go to the
 * system browser, any other scheme is dropped. isTopFrame is iOS only; elsewhere every request is top level.
 */
export function decideNavigation(req: { url: string; isTopFrame?: boolean }, p: StoreCartProvider): NavigationDecision {
  if (req.isTopFrame === false) return { allow: true, openExternally: false };
  if (p.isAllowedUrl(req.url)) return { allow: true, openExternally: false };
  let web = false;
  try {
    const protocol = new URL(req.url).protocol;
    web = protocol === 'http:' || protocol === 'https:';
  } catch {
    web = false;
  }
  return { allow: false, openExternally: web };
}
