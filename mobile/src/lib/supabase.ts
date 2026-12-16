import { createClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';
import { SUPABASE_KEY, SUPABASE_URL } from './config';
import { secureStorage } from './secureStorage';

// Only the publishable key is in the app. What a volunteer can read or write
// is enforced by Row Level Security and server functions, not by this code.
export const supabase = createClient(SUPABASE_URL || 'https://not-configured.invalid', SUPABASE_KEY || 'missing', {
  auth: {
    storage: secureStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// Refresh tokens only while the app is in the foreground.
AppState.addEventListener('change', (state) => {
  if (state === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});
