// Metro bundler config.
//
// Plain Expo default. The previous Sentry wrapper (getSentryExpoConfig) and
// its Debug ID / source-map upload path were removed together with the
// @sentry/react-native dependency in the RLS Mobile re-identification.
const { getDefaultConfig } = require("expo/metro-config")

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname)

module.exports = config
