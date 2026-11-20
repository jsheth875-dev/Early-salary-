// metro.config.js
// Plain Expo defaults, plus a cap on helper processes so building on a PC with
// limited memory does not crash with "process out of memory".
// (The old custom "metro-cache" FileStore was removed: it could make Metro exit
// silently right after "Starting Metro Bundler", which broke the Android bundle step.
// Expo already caches builds on its own.)
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

config.maxWorkers = 2;

module.exports = config;