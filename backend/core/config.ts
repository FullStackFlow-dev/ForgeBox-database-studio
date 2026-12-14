export interface PlatformEnvironmentConfig {
  appName: string;
  appEnv: string;
  appPort: number;
  databaseUrl: string;
  redisUrl: string;
  awsRegion: string;
  gcpProjectId: string;
}

export function loadPlatformConfig(): PlatformEnvironmentConfig {
  return {
    appName: process.env.APP_NAME || 'ForgeBox Enterprise Platform',
    appEnv: process.env.APP_ENV || process.env.NODE_ENV || 'development',
    appPort: Number(process.env.APP_PORT || process.env.PORT || 3000),
    databaseUrl: process.env.DATABASE_URL || 'postgresql://forgebox:forgebox@postgres:5432/forgebox',
    redisUrl: process.env.REDIS_URL || 'redis://redis:6379/0',
    awsRegion: process.env.AWS_REGION || 'eu-west-1',
    gcpProjectId: process.env.GCP_PROJECT_ID || '',
  };
}
