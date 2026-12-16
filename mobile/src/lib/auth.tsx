import type { Session } from '@supabase/supabase-js';
import * as Network from 'expo-network';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { getKv, setKv, wipeLocalData } from './db';
import { outboxCounts } from './repo';
import { notifyLocalChange } from './events';
import { wipePhotoFiles } from './photos';
import { getCachedProfile, refreshReferenceData, type CachedProfile } from './refData';
import { supabase } from './supabase';
import { syncNow } from './sync';

interface AuthState {
  ready: boolean;
  session: Session | null;
  profile: CachedProfile | null;
  refreshError: string | null;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<CachedProfile | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const userIdRef = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    const uid = userIdRef.current;
    if (!uid) return;
    // Reports on this phone belong to the volunteer who made them. If someone
    // else signs in, start fresh, unless the previous volunteer has unsent reports.
    const owner = await getKv('owner_id');
    if (owner && owner !== uid) {
      const c = await outboxCounts();
      if (c.waiting + c.failed + c.drafts > 0) {
        setRefreshError('This phone has unsent reports from another volunteer. They will not upload under your account; contact Wildcare for help.');
        return;
      }
      await wipeLocalData();
      wipePhotoFiles();
    }
    if (owner !== uid) await setKv('owner_id', uid);
    try {
      await refreshReferenceData(uid);
      setRefreshError(null);
    } catch (e) {
      // Offline is normal on a beach; cached lists keep working.
      const msg = (e as Error).message ?? '';
      if (!/network|fetch|timed out/i.test(msg)) setRefreshError(msg);
    }
    setProfile(await getCachedProfile());
    syncNow().catch(() => undefined);
  }, []);

  useEffect(() => {
    // A volunteer signed in at home stays signed in on the beach: the stored
    // session is used offline and refreshed on the next connection.
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      userIdRef.current = data.session?.user.id ?? null;
      setProfile(await getCachedProfile());
      setReady(true);
      if (data.session) refresh();
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      const changedUser = (s?.user.id ?? null) !== userIdRef.current;
      userIdRef.current = s?.user.id ?? null;
      if (event === 'SIGNED_IN' && changedUser) refresh();
    });
    return () => sub.subscription.unsubscribe();
  }, [refresh]);

  // Upload when signal returns and when the app comes back to the foreground.
  const lastForegroundRefresh = useRef(0);
  useEffect(() => {
    lastForegroundRefresh.current = Date.now(); // launch already refreshed
    const net = Network.addNetworkStateListener((state) => {
      if (state.isInternetReachable && userIdRef.current) refresh();
    });
    const app = AppState.addEventListener('change', (s) => {
      if (s !== 'active' || !userIdRef.current) return;
      // Pick up list and form changes (such as new help text) at most every 15 minutes.
      if (Date.now() - lastForegroundRefresh.current > 15 * 60_000) {
        lastForegroundRefresh.current = Date.now();
        refresh();
      } else {
        syncNow().catch(() => undefined);
      }
    });
    const timer = setInterval(() => {
      if (userIdRef.current) syncNow().catch(() => undefined);
    }, 60_000);
    return () => {
      net.remove();
      app.remove();
      clearInterval(timer);
    };
  }, [refresh]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    await wipeLocalData();
    wipePhotoFiles();
    userIdRef.current = null;
    setProfile(null);
    setSession(null);
    notifyLocalChange();
  }, []);

  return (
    <Ctx.Provider value={{ ready, session, profile, refreshError, refresh, signOut }}>{children}</Ctx.Provider>
  );
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside AuthProvider');
  return v;
}
