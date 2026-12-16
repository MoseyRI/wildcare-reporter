// GPS fix for a bird, with accuracy, an optional map pin to adjust it, and a
// Rhode Island sanity check. Location is used only while this screen is open.
import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { Alert, Platform, Text, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import { ANDROID_MAPS_ENABLED } from '../lib/config';
import { ACCURACY_WARNING_M, formatCoord, isInRhodeIsland } from '../lib/geo';
import { Banner, Button, Card, colors, styles } from './ui';

export interface GpsFix {
  gps_lat: number;
  gps_lng: number;
  gps_accuracy_m: number | null;
  gps_captured_at: string;
}

const MAPS_AVAILABLE = Platform.OS === 'ios' || ANDROID_MAPS_ENABLED;
const GOOD_ENOUGH_M = 10;
const WATCH_MS = 90_000;

export function LocationCard({
  fix,
  point,
  editable,
  onFix,
  onAdjust,
}: {
  fix: GpsFix | null;
  point: { lat: number; lng: number } | null;
  editable: boolean;
  onFix: (f: GpsFix) => void;
  onAdjust: (lat: number, lng: number) => void;
}) {
  const [perm, setPerm] = useState<'unknown' | 'ask' | 'granted' | 'denied'>('unknown');
  const [watching, setWatching] = useState(false);
  const best = useRef<GpsFix | null>(fix);
  const adjusted = !!(fix && point && (fix.gps_lat !== point.lat || fix.gps_lng !== point.lng));

  useEffect(() => {
    Location.getForegroundPermissionsAsync().then((p) =>
      setPerm(p.granted ? 'granted' : p.canAskAgain ? 'ask' : 'denied'),
    );
  }, []);

  // Watch for a better fix for up to 90 s, or until accuracy is within 10 m.
  useEffect(() => {
    if (perm !== 'granted' || !editable) return;
    if (fix && fix.gps_accuracy_m != null && fix.gps_accuracy_m <= GOOD_ENOUGH_M) return;
    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;
    Location.watchPositionAsync({ accuracy: Location.Accuracy.BestForNavigation, timeInterval: 2000, distanceInterval: 0 }, (loc) => {
      const acc = loc.coords.accuracy ?? null;
      const cur = best.current;
      if (!cur || (acc != null && (cur.gps_accuracy_m == null || acc < cur.gps_accuracy_m))) {
        const next: GpsFix = {
          gps_lat: loc.coords.latitude,
          gps_lng: loc.coords.longitude,
          gps_accuracy_m: acc,
          gps_captured_at: new Date(loc.timestamp).toISOString(),
        };
        best.current = next;
        onFix(next);
      }
      if (acc != null && acc <= GOOD_ENOUGH_M) {
        sub?.remove();
        setWatching(false);
      }
    })
      .then((s) => {
        if (cancelled) s.remove();
        else {
          sub = s;
          setWatching(true);
        }
      })
      .catch(() => setWatching(false));
    const t = setTimeout(() => {
      sub?.remove();
      setWatching(false);
    }, WATCH_MS);
    return () => {
      cancelled = true;
      clearTimeout(t);
      sub?.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [perm, editable]);

  const ask = async () => {
    const p = await Location.requestForegroundPermissionsAsync();
    setPerm(p.granted ? 'granted' : 'denied');
  };

  const adjust = (lat: number, lng: number) => {
    if (!isInRhodeIsland(lat, lng)) {
      Alert.alert('Outside Rhode Island?', 'That point is outside the Rhode Island coast. Keep it?', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Keep', onPress: () => onAdjust(lat, lng) },
      ]);
      return;
    }
    onAdjust(lat, lng);
  };

  return (
    <Card title="Location">
      {perm === 'ask' ? (
        <>
          <Text style={styles.body}>
            The app records where each bird was found. It uses your location only while this screen is open, never in the
            background.
          </Text>
          <Button title="Allow location" onPress={ask} />
        </>
      ) : null}
      {perm === 'denied' ? (
        <Banner kind="error">Location is off for Wildcare Reporter. Turn it on in your phone’s Settings to record where the bird was found.</Banner>
      ) : null}

      {fix ? (
        <>
          <Text style={styles.body}>
            {point ? formatCoord(point.lat, point.lng) : formatCoord(fix.gps_lat, fix.gps_lng)}
            {adjusted ? '  (pin moved)' : ''}
          </Text>
          <Text style={styles.muted}>
            {fix.gps_accuracy_m != null ? `GPS within ${Math.round(fix.gps_accuracy_m)} m` : 'GPS accuracy unknown'}
            {watching ? ' · improving…' : ''}
          </Text>
          {fix.gps_accuracy_m != null && fix.gps_accuracy_m > ACCURACY_WARNING_M ? (
            <Banner>Weak GPS fix. Wait a moment for it to improve, or drag the pin to where the bird is.</Banner>
          ) : null}
          {!isInRhodeIsland(fix.gps_lat, fix.gps_lng) ? (
            <Banner>This GPS fix is outside Rhode Island. Check it, or drag the pin.</Banner>
          ) : null}
        </>
      ) : perm === 'granted' ? (
        <Text style={styles.muted}>Getting a GPS fix… The first fix can take 10 to 30 seconds without cell signal.</Text>
      ) : null}

      {fix && MAPS_AVAILABLE ? (
        <View style={{ height: 220, borderRadius: 10, overflow: 'hidden', borderWidth: 1, borderColor: colors.line }}>
          <MapView
            style={{ flex: 1 }}
            initialRegion={{
              latitude: point?.lat ?? fix.gps_lat,
              longitude: point?.lng ?? fix.gps_lng,
              latitudeDelta: 0.004,
              longitudeDelta: 0.004,
            }}
            mapType="hybrid"
            showsUserLocation={false}
            toolbarEnabled={false}
          >
            <Marker
              coordinate={{ latitude: point?.lat ?? fix.gps_lat, longitude: point?.lng ?? fix.gps_lng }}
              draggable={editable}
              onDragEnd={(e) => adjust(e.nativeEvent.coordinate.latitude, e.nativeEvent.coordinate.longitude)}
              accessibilityLabel="Bird location pin. Drag to adjust."
            />
          </MapView>
        </View>
      ) : null}
      {fix && MAPS_AVAILABLE && editable ? <Text style={styles.muted}>Press and hold the pin, then drag it to adjust.</Text> : null}
      {adjusted && editable && fix ? (
        <Button title="Reset pin to GPS" kind="secondary" onPress={() => onAdjust(fix.gps_lat, fix.gps_lng)} />
      ) : null}
    </Card>
  );
}
