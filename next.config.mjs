import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: process.env.NEXT_DIST || '.next',
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: false,
  async redirects() { return [{ source: '/money', destination: '/finances', permanent: false }, { source: '/settings/connections', destination: '/settings/connectors', permanent: false }]; },
  outputFileTracingRoot: root,
  serverExternalPackages: ['postgres', 'nodemailer', 'web-push'],
  // A page you just left opens again without waiting. Every change in the CRM clears this, so it never shows an old number after a save.
  experimental: { serverActions: { bodySizeLimit: '4mb' }, staleTimes: { dynamic: 30, static: 60 } },
  // /setup applies db/schema.sql on first run — make sure the file ships with the serverless function.
  outputFileTracingIncludes: { '/setup': ['./db/schema.sql'] },
  webpack: (config) => {
    config.resolve.alias['@'] = path.join(root, 'src');
    return config;
  },
};
export default nextConfig;
