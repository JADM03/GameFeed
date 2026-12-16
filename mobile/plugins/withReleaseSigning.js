const { withAppBuildGradle } = require('expo/config-plugins');

const RELEASE_SIGNING = `        release {
            def keystorePath = System.getenv('GAMEFEED_KEYSTORE_PATH')
            // Only set when the file exists, so debug builds configure without the variables.
            if (keystorePath && file(keystorePath).exists()) {
                storeFile file(keystorePath)
                storePassword System.getenv('GAMEFEED_KEYSTORE_PASSWORD')
                keyAlias System.getenv('GAMEFEED_KEY_ALIAS')
                keyPassword System.getenv('GAMEFEED_KEY_PASSWORD')
            }
        }
`;

const GUARD = `
// Never build a release with the debug key: stop if the signing keystore is missing.
gradle.taskGraph.whenReady { graph ->
    def keystorePath = System.getenv('GAMEFEED_KEYSTORE_PATH')
    if (graph.allTasks.any { it.name.contains('Release') } && !keystorePath) {
        throw new GradleException("Falta la clave de firma: define GAMEFEED_KEYSTORE_PATH para compilar el release")
    }
}
`;

// Returns the index just after the "{...}" block that opens at or after `from`.
function blockEnd(text, from) {
  let depth = 0;
  for (let i = text.indexOf('{', from); i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return i + 1;
  }
  return -1;
}

function addReleaseSigning(gradle) {
  if (gradle.includes('signingConfigs.release')) return gradle;

  const signingStart = gradle.search(/^\s*signingConfigs\s*\{/m);
  if (signingStart === -1) {
    throw new Error('withReleaseSigning: signingConfigs block not found in build.gradle');
  }
  const signingOpen = gradle.indexOf('{', signingStart);
  let out = gradle.slice(0, signingOpen + 1) + '\n' + RELEASE_SIGNING.replace(/\n$/, '') +
    gradle.slice(signingOpen + 1);

  const typesStart = out.search(/^\s*buildTypes\s*\{/m);
  if (typesStart === -1) {
    throw new Error('withReleaseSigning: buildTypes block not found in build.gradle');
  }
  const typesEnd = blockEnd(out, typesStart);
  const types = out.slice(typesStart, typesEnd);
  const releaseStart = types.search(/^\s*release\s*\{/m);
  if (releaseStart === -1) {
    throw new Error('withReleaseSigning: buildTypes.release block not found in build.gradle');
  }
  const releaseEnd = blockEnd(types, releaseStart);
  const release = types.slice(releaseStart, releaseEnd);
  if (!release.includes('signingConfig signingConfigs.debug')) {
    throw new Error('withReleaseSigning: buildTypes.release does not use signingConfigs.debug');
  }
  const newRelease = release.replace('signingConfig signingConfigs.debug', 'signingConfig signingConfigs.release');
  out = out.slice(0, typesStart) + types.slice(0, releaseStart) + newRelease +
    types.slice(releaseEnd) + out.slice(typesEnd);

  return out.replace(/\s*$/, '\n') + GUARD;
}

const withReleaseSigning = (config) =>
  withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language !== 'groovy') {
      throw new Error('withReleaseSigning: only a Groovy app/build.gradle is supported');
    }
    mod.modResults.contents = addReleaseSigning(mod.modResults.contents);
    return mod;
  });

module.exports = withReleaseSigning;
module.exports.default = withReleaseSigning;
module.exports.addReleaseSigning = addReleaseSigning;
