// Map of beaches for "Choose your beaches". Tap a pin to see the beach, then
// choose it from the panel under the map. Pins are coloured by how many
// walkers a beach already has.
import { useMemo, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import { nearbyLandmark, pinKind, walkerLabel, type PinKind } from '../lib/beachChoice';
import { ANDROID_MAPS_ENABLED } from '../lib/config';
import type { Beach } from '../lib/types';
import { Button, colors, styles } from './ui';

export const MAPS_AVAILABLE = Platform.OS === 'ios' || ANDROID_MAPS_ENABLED;

const PIN: Record<PinKind, string> = {
  mine: '#0b5d7a', // blue: yours
  none: '#c0392b', // red: no walkers yet
  one: '#e67e22', // orange: needs one more
  covered: '#2e8b57', // green: has 2 or more
};

const RHODE_ISLAND = { latitude: 41.55, longitude: -71.5, latitudeDelta: 0.75, longitudeDelta: 0.6 };

export interface MapItem {
  beach: Beach;
  walkers: number;
  mine: boolean;
}

export function BeachMap({
  items,
  allBeaches,
  position,
  busy,
  onChoose,
}: {
  items: MapItem[];
  allBeaches: Beach[];
  position: { lat: number; lng: number } | null;
  busy: boolean;
  onChoose: (beach: Beach, walkers: number) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = useMemo(() => items.find((x) => x.beach.id === selectedId) ?? null, [items, selectedId]);

  if (!MAPS_AVAILABLE) {
    return <Text style={styles.muted}>The map isn’t set up on Android yet. Use the list instead.</Text>;
  }

  const region = position
    ? { latitude: position.lat, longitude: position.lng, latitudeDelta: 0.12, longitudeDelta: 0.12 }
    : RHODE_ISLAND;

  return (
    <View style={{ gap: 10 }}>
      <View style={{ height: 420, borderRadius: 10, overflow: 'hidden', borderWidth: 1, borderColor: colors.line }}>
        <MapView
          style={{ flex: 1 }}
          initialRegion={region}
          mapType="hybrid"
          showsUserLocation={!!position}
          toolbarEnabled={false}
        >
          {items.map(({ beach, walkers, mine }) => (
            <Marker
              key={beach.id}
              identifier={beach.id}
              coordinate={{ latitude: beach.center_lat, longitude: beach.center_lng }}
              pinColor={PIN[pinKind(walkers, mine)]}
              tracksViewChanges={false}
              onPress={() => setSelectedId(beach.id)}
              accessibilityLabel={`${beach.name}. ${mine ? 'Your beach' : walkerLabel(walkers)}`}
            />
          ))}
        </MapView>
      </View>
      <Legend />
      {selected ? (
        <View style={{ padding: 12, borderRadius: 10, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, gap: 4 }}>
          <Text style={[styles.body, { fontWeight: '700' }]}>{selected.beach.name}</Text>
          {nearbyLandmark(selected.beach, allBeaches) ? (
            <Text style={styles.muted}>{nearbyLandmark(selected.beach, allBeaches)}</Text>
          ) : null}
          <Text style={styles.muted}>
            {[selected.beach.town, selected.beach.ownership === 'private' ? 'Private: stay along the shoreline' : null]
              .filter(Boolean)
              .join(' · ')}
          </Text>
          {selected.mine ? (
            <Text style={{ color: colors.okInk, fontWeight: '700' }}>This is one of your beaches.</Text>
          ) : (
            <>
              <Text style={{ color: colors.warnInk, fontWeight: '700' }}>{walkerLabel(selected.walkers)}</Text>
              <Button title="Choose this beach" busy={busy} onPress={() => onChoose(selected.beach, selected.walkers)} />
            </>
          )}
        </View>
      ) : (
        <Text style={styles.muted}>Tap a pin to see the beach and choose it.</Text>
      )}
    </View>
  );
}

function Legend() {
  const row: [PinKind, string][] = [
    ['none', 'No walkers'],
    ['one', 'Needs one more'],
    ['covered', '2 or more'],
    ['mine', 'Yours'],
  ];
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }} accessibilityRole="text">
      {row.map(([k, label]) => (
        <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: PIN[k] }} />
          <Text style={styles.muted}>{label}</Text>
        </View>
      ))}
    </View>
  );
}
