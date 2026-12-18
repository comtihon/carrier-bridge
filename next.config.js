// eslint-disable-next-line @typescript-eslint/no-require-imports -- CommonJS config file
const { version } = require("./package.json");

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "export",
  reactStrictMode: true,
  images: { unoptimized: true },
  // Release name for error reports; the release job builds after VERSION and
  // package.json agree, so this is the tag being published.
  env: { NEXT_PUBLIC_BRIDGE_VERSION: version },
};

module.exports = nextConfig;
