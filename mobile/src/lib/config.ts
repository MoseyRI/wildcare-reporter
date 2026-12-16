import Constants from 'expo-constants';

const extra = (Constants.expoConfig?.extra ?? {}) as {
  supabaseUrl?: string;
  supabaseKey?: string;
  androidMapsEnabled?: boolean;
};

function checkUrl(url: string): string {
  // HTTPS only. Plain HTTP is allowed solely for a local Supabase stack during development.
  const ok = /^https:\/\/[a-z0-9.-]+(:\d+)?\/?$/i.test(url) || (__DEV__ && /^http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.\d+\.\d+)(:\d+)?\/?$/.test(url));
  return ok ? url.replace(/\/$/, '') : '';
}

export const SUPABASE_URL = checkUrl(extra.supabaseUrl ?? '');
export const SUPABASE_KEY = extra.supabaseKey ?? '';
export const IS_CONFIGURED = SUPABASE_URL !== '' && SUPABASE_KEY !== '';
export const ANDROID_MAPS_ENABLED = !!extra.androidMapsEnabled;
export const APP_VERSION = `${Constants.expoConfig?.version ?? '0.0.0'}`;
export const PHOTO_BUCKET = 'bird-photos';
