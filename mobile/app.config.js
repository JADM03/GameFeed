// Expo reads app.json first and passes it here as `config`. The only thing added is the
// Android versionCode, taken from the build environment (absent in Expo Go and local runs).
module.exports = ({ config }) => {
  const raw = process.env.GAMEFEED_VERSION_CODE;
  if (raw === undefined || raw === '') return config;
  if (!/^[1-9][0-9]*$/.test(raw)) {
    throw new Error(`GAMEFEED_VERSION_CODE must be a positive integer, got "${raw}"`);
  }
  return { ...config, android: { ...config.android, versionCode: Number(raw) } };
};
