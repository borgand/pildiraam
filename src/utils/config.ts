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
  imageCache: {
    enabled: process.env['IMAGE_CACHE_ENABLED'] !== 'false', // enabled by default
    directory: process.env['IMAGE_CACHE_DIR'] || './cache/images',
    maxSizeGB: parseFloat(process.env['IMAGE_CACHE_MAX_SIZE_GB'] || '5'),
    initialLoadCount: parseInt(process.env['IMAGE_CACHE_INITIAL_LOAD'] || '40', 10)
  },
  isDevelopment: () => config.nodeEnv === 'development',
  isProduction: () => config.nodeEnv === 'production'
};

export default config;