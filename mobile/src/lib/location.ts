// One place to get location permission for the whole app. The phone remembers
// the answer, so volunteers are asked once (choose "While Using the App"), not
// per bird. Foreground only: location is never used in the background.
import * as Location from 'expo-location';

export type LocationPerm = 'granted' | 'denied';

let pending: Promise<LocationPerm> | null = null;

export function ensureLocationPermission(): Promise<LocationPerm> {
  pending ??= (async () => {
    try {
      const current = await Location.getForegroundPermissionsAsync();
      if (current.granted) return 'granted';
      if (!current.canAskAgain) return 'denied';
      const asked = await Location.requestForegroundPermissionsAsync();
      return asked.granted ? 'granted' : 'denied';
    } finally {
      pending = null;
    }
  })();
  return pending;
}
