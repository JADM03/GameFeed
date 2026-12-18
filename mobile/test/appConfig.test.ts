const appJson = require('../app.json');
const makeConfig: (ctx: { config: any }) => any = require('../app.config.js');

describe('app.config', () => {
  const original = process.env.GAMEFEED_VERSION_CODE;
  afterEach(() => {
    if (original === undefined) delete process.env.GAMEFEED_VERSION_CODE;
    else process.env.GAMEFEED_VERSION_CODE = original;
  });

  it('without GAMEFEED_VERSION_CODE the config is app.json unchanged', () => {
    delete process.env.GAMEFEED_VERSION_CODE;
    expect(makeConfig({ config: appJson.expo })).toEqual(appJson.expo);
  });

  it('GAMEFEED_VERSION_CODE sets android.versionCode as a number', () => {
    process.env.GAMEFEED_VERSION_CODE = '12345';
    const out = makeConfig({ config: appJson.expo });
    expect(out.android.versionCode).toBe(12345);
    expect(out.android.package).toBe('com.jadm03.gamefeed');
  });

  it('a non-numeric GAMEFEED_VERSION_CODE throws', () => {
    process.env.GAMEFEED_VERSION_CODE = 'abc';
    expect(() => makeConfig({ config: appJson.expo })).toThrow();
  });

  it('app.json has the package, a semver version and the signing plugin', () => {
    expect(appJson.expo.android.package).toBe('com.jadm03.gamefeed');
    expect(appJson.expo.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(appJson.expo.plugins).toContain('./plugins/withReleaseSigning');
  });

  it('the app may rotate', () => {
    expect(appJson.expo.orientation).toBe('default');
  });
});
