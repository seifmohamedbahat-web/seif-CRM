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
  experimental: { serverActions: { bodySizeLimit: '4mb' } },
  // /setup applies db/schema.sql on first run — make sure the file ships with the serverless function.
  outputFileTracingIncludes: { '/setup': ['./db/schema.sql'] },
  webpack: (config) => {
    config.resolve.alias['@'] = path.join(root, 'src');
    return config;
  },
};
export default nextConfig;
