import dotenv from 'dotenv';

dotenv.config();

export const config = {
  port: parseInt(process.env['PORT'] || '3000', 10),
  nodeEnv: process.env['NODE_ENV'] || 'development',
  cacheTtlMinutes: parseInt(process.env['CACHE_TTL_MINUTES'] || '60', 10),
  weatherApiKey: process.env['WEATHER_API_KEY'],
  requireBasicAuth: process.env['REQUIRE_BASIC_AUTH'] === 'true',
  basicAuthUser: process.env['BASIC_AUTH_USER'],
  basicAuthPass: process.env['BASIC_AUTH_PASS'],
  allowedIps: process.env['ALLOWED_IPS']?.split(',').map(ip => ip.trim()) || [],
  isDevelopment: () => config.nodeEnv === 'development',
  isProduction: () => config.nodeEnv === 'production'
};

export default config;