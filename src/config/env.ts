import dotenv from "dotenv";

dotenv.config();

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  port: Number(process.env.PORT ?? 3000),
  apiPrefix: process.env.API_PREFIX ?? "/api/v1",
  databaseUrl: process.env.DATABASE_URL ?? "postgresql://echospace_user:echospace_pass@localhost:5432/echospace_dev",
  redisUrl: process.env.REDIS_URL ?? "redis://:echospace_redis_pass@localhost:6379",
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET ?? "dev_access_secret",
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET ?? "dev_refresh_secret",
  accessTokenTtlMinutes: Number(process.env.ACCESS_TOKEN_TTL_MINUTES ?? 15),
  sessionIdleTimeoutMinutes: Number(process.env.SESSION_IDLE_TIMEOUT_MINUTES ?? 30),
  rememberMeMaxDays: Number(process.env.REMEMBER_ME_MAX_DAYS ?? 30),
  loginMaxAttempts: Number(process.env.LOGIN_MAX_ATTEMPTS ?? 5),
  loginLockoutMinutes: Number(process.env.LOGIN_LOCKOUT_MINUTES ?? 15),
  passwordResetTtlMinutes: Number(process.env.PASSWORD_RESET_TTL_MINUTES ?? 60),
  echoInitialEnergy: Number(process.env.ECHO_INITIAL_ENERGY ?? 100),
  echoMaxEnergy: Number(process.env.ECHO_MAX_ENERGY ?? 100),
  echoDecayPerHour: Number(process.env.ECHO_DECAY_PER_HOUR ?? 3),
  echoBoostAmount: Number(process.env.ECHO_BOOST_AMOUNT ?? 20),
  echoGracePeriodHours: Number(process.env.ECHO_GRACE_PERIOD_HOURS ?? 24),
  echoRadiusMinMeters: Number(process.env.ECHO_RADIUS_MIN_METERS ?? 100),
  echoRadiusMaxMeters: Number(process.env.ECHO_RADIUS_MAX_METERS ?? 500),
  echoRadiusDefaultMeters: Number(process.env.ECHO_RADIUS_DEFAULT_METERS ?? 250),
  mapMaxSearchRadiusMeters: Number(process.env.MAP_MAX_SEARCH_RADIUS_METERS ?? 5000),
  privacyLocationApproxMeters: Number(process.env.PRIVACY_LOCATION_APPROX_METERS ?? 50),
  accountDeletionGraceDays: Number(process.env.ACCOUNT_DELETION_GRACE_DAYS ?? 30),
  followRequestExpiryDays: Number(process.env.FOLLOW_REQUEST_EXPIRY_DAYS ?? 30),
  logRetentionDays: Number(process.env.LOG_RETENTION_DAYS ?? 90),
};
