const add: (gradle: string) => string =
  require('../plugins/withReleaseSigning').addReleaseSigning;

const fixture = `android {
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            // Caution! In production, you need to generate your own keystore file.
            signingConfig signingConfigs.debug
            minifyEnabled false
        }
    }
}
`;

function block(text: string, name: string): string {
  const start = text.indexOf(`${name} {`);
  let depth = 0;
  for (let i = text.indexOf('{', start); i < text.length; i++) {
    if (text[i] === '{') depth++;
    if (text[i] === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  return '';
}

describe('addReleaseSigning', () => {
  it('adds a release signing config that reads the four GAMEFEED_ variables', () => {
    const out = add(fixture);
    const signing = block(out, 'signingConfigs');
    expect(signing).toContain('release {');
    for (const v of [
      'GAMEFEED_KEYSTORE_PATH',
      'GAMEFEED_KEYSTORE_PASSWORD',
      'GAMEFEED_KEY_ALIAS',
      'GAMEFEED_KEY_PASSWORD',
    ]) {
      expect(out).toContain(v);
    }
  });

  it('the release build type uses it', () => {
    const types = block(add(fixture), 'buildTypes');
    const release = block(types, 'release');
    expect(release).toContain('signingConfig signingConfigs.release');
    expect(release).not.toContain('signingConfigs.debug');
    expect(block(types, 'debug')).toContain('signingConfig signingConfigs.debug');
  });

  it('applying it twice changes nothing', () => {
    expect(add(add(fixture))).toBe(add(fixture));
  });

  it('throws when the expected blocks are missing', () => {
    expect(() => add('android {}')).toThrow(/signingConfigs/);
  });

  it('a release task without the keystore stops the build', () => {
    const out = add(fixture);
    expect(out).toContain('gradle.taskGraph.whenReady');
    expect(out).toContain('GradleException');
    expect(out).toContain('Falta la clave de firma');
    expect(out).toMatch(/contains\(['"]Release['"]\)/);
    expect(out).toContain("System.getenv('GAMEFEED_KEYSTORE_PATH')");
  });

  it('the release guard also stops on a missing keystore file or missing passwords/alias', () => {
    const out = add(fixture);
    const guard = out.slice(out.indexOf('gradle.taskGraph.whenReady'));
    expect(guard).toContain('exists()');
    for (const v of [
      'GAMEFEED_KEYSTORE_PASSWORD',
      'GAMEFEED_KEY_ALIAS',
      'GAMEFEED_KEY_PASSWORD',
    ]) {
      expect(guard).toContain(v);
    }
    expect(guard).toContain('Falta la clave de firma');
  });
});
