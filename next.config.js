// eslint-disable-next-line @typescript-eslint/no-require-imports -- CommonJS config file
const { version } = require("./package.json");

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "export",
  reactStrictMode: true,
  // TypeScript sources of the workspace package.
  transpilePackages: ["carrier-chat"],
  images: { unoptimized: true },
  // Release name for error reports; the release job writes the
  // version it publishes into package.json before it builds.
  env: { NEXT_PUBLIC_BRIDGE_VERSION: version },
};

module.exports = nextConfig;
