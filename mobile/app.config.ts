import type { ExpoConfig } from 'expo/config';

// Public settings only. The Supabase URL and publishable key are designed to
// ship inside the app; Row Level Security on the server decides what each
// signed-in volunteer can see. Never put a service-role key or any other
// secret in this file or in an EXPO_PUBLIC_ variable.
const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const supabaseKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';
const androidMapsKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY ?? '';

if (supabaseKey.startsWith('sb_secret_') || /service_role/.test(supabaseKey)) {
  throw new Error('Refusing to build: EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY looks like a secret key.');
}

const config: ExpoConfig = {
  name: 'Wildcare Reporter',
  slug: 'wildcare-reporter',
  scheme: 'wildcarereporter',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  ios: {
    bundleIdentifier: 'org.wildcare.reporter',
    supportsTablet: false,
    infoPlist: {
      NSLocationWhenInUseUsageDescription:
        'Wildcare Reporter records where each bird was found and suggests the beach you are on. Location is used only while the app is open.',
      NSCameraUsageDescription: 'Wildcare Reporter takes back and belly photos of each bird for COASST.',
      NSPhotoLibraryUsageDescription: 'Pick bird photos you already took.',
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: 'org.wildcare.reporter',
    // Keep queued reports and photos out of cloud backups.
    allowBackup: false,
    adaptiveIcon: {
      backgroundColor: '#E6F4FE',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    permissions: [
      'android.permission.ACCESS_COARSE_LOCATION',
      'android.permission.ACCESS_FINE_LOCATION',
      'android.permission.CAMERA',
    ],
    blockedPermissions: [
      'android.permission.ACCESS_BACKGROUND_LOCATION',
      'android.permission.RECORD_AUDIO',
      'android.permission.READ_CONTACTS',
    ],
    ...(androidMapsKey ? { config: { googleMaps: { apiKey: androidMapsKey } } } : {}),
  },
  plugins: [
    'expo-router',
    'expo-sqlite',
    'expo-secure-store',
    [
      'expo-location',
      {
        locationWhenInUsePermission:
          'Wildcare Reporter records where each bird was found and suggests the beach you are on. Location is used only while the app is open.',
        isAndroidBackgroundLocationEnabled: false,
        isIosBackgroundLocationEnabled: false,
      },
    ],
    [
      'expo-image-picker',
      {
        cameraPermission: 'Wildcare Reporter takes back and belly photos of each bird for COASST.',
        photosPermission: 'Pick bird photos you already took.',
        microphonePermission: false,
      },
    ],
  ],
  extra: {
    supabaseUrl,
    supabaseKey,
    // iOS uses Apple Maps (no key). Android needs a Google Maps key, otherwise
    // the app shows coordinates without a map.
    androidMapsEnabled: androidMapsKey.length > 0,
  },
};

export default config;
