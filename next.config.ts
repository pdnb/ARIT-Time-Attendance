import type { NextConfig } from 'next';

const config: NextConfig = {
  serverExternalPackages: ['pg', 'exceljs'],
  poweredByHeader: false,
};
export default config;
