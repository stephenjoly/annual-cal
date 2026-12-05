export interface AppConfig {
  port: number;
  appUrl: string;
  databaseUrl: string;
  sessionSecret: string;
  googleClientId: string;
  googleClientSecret: string;
  resendApiKey: string;
  emailFrom: string;
  cookieSecure: boolean;
  isProduction: boolean;
}
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const isProduction = env.NODE_ENV === 'production';
  const sessionSecret = env.SESSION_SECRET?.trim();
  if (!sessionSecret && isProduction) throw new Error('SESSION_SECRET is required in production');
  if (!sessionSecret) console.warn('SESSION_SECRET missing: using an insecure development-only secret');
  const port = Number(env.PORT || 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be a valid TCP port');
  const appUrl = (env.APP_URL?.trim() || 'http://localhost:5173').replace(/\/+$/, '');
  const url = new URL(appUrl);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('APP_URL must use HTTP or HTTPS');
  return { port, appUrl, databaseUrl: env.DATABASE_URL || '',
    sessionSecret: sessionSecret || 'annual-cal-insecure-development-only',
    googleClientId: env.GOOGLE_CLIENT_ID || '', googleClientSecret: env.GOOGLE_CLIENT_SECRET || '',
    resendApiKey: env.RESEND_API_KEY || '', emailFrom: env.EMAIL_FROM || '',
    cookieSecure: appUrl.startsWith('https://'), isProduction };
}
