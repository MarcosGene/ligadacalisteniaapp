const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

config.resolver = {
  ...config.resolver,
  blockList: [
    ...(config.resolver?.blockList
      ? Array.isArray(config.resolver.blockList)
        ? config.resolver.blockList
        : [config.resolver.blockList]
      : []),
    /.*expo-notifications.*_tmp_.*\//,
    /.*_tmp_\d+.*/,
  ],
};

module.exports = config;
