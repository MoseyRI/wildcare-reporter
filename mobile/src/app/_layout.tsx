import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { BrandHeaderTitle } from '../components/Brand';
import { Banner, KeyboardDoneBar, Screen, colors } from '../components/ui';
import { AuthProvider } from '../lib/auth';
import { IS_CONFIGURED } from '../lib/config';
import { getDb } from '../lib/db';

export default function RootLayout() {
  const [dbError, setDbError] = useState<string | null>(null);
  const [dbReady, setDbReady] = useState(false);
  useEffect(() => {
    getDb()
      .then(() => setDbReady(true))
      .catch((e) => setDbError((e as Error).message));
  }, []);

  if (!IS_CONFIGURED || dbError) {
    return (
      <SafeAreaProvider>
        <Screen>
          <Banner kind="error">
            <Text>
              {!IS_CONFIGURED
                ? 'This build is missing its server settings (EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY, HTTPS only).'
                : `Could not open the on-phone database: ${dbError}`}
            </Text>
          </Banner>
        </Screen>
      </SafeAreaProvider>
    );
  }
  if (!dbReady) return null;

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <StatusBar style="dark" />
        <Stack
          screenOptions={{
            headerTitleStyle: { fontWeight: '700' },
            headerBackTitle: 'Back',
            // iOS 26 makes the header see-through by default, which hid the top
            // of every screen (the greeting and "Start a survey" on Home).
            headerTransparent: false,
            headerStyle: { backgroundColor: colors.bg },
          }}
        >
          <Stack.Screen name="index" options={{ title: 'Wildcare Reporter', headerTitle: () => <BrandHeaderTitle /> }} />
          <Stack.Screen name="sign-in" options={{ title: 'Sign in', headerBackVisible: false }} />
          <Stack.Screen name="beaches" options={{ title: 'Choose your beaches' }} />
          <Stack.Screen name="survey/new" options={{ title: 'New survey' }} />
          <Stack.Screen name="survey/[id]" options={{ title: 'Survey' }} />
          <Stack.Screen name="bird/[id]" options={{ title: 'Bird' }} />
        </Stack>
        <KeyboardDoneBar />
      </AuthProvider>
    </SafeAreaProvider>
  );
}
