// "Choose your beach": volunteers adopt the beaches they'll walk regularly,
// and can leave one. Beaches that still need walkers are listed first.
import * as Location from 'expo-location';
import { Redirect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { BeachMap } from '../components/BeachMap';
import { Banner, Button, Card, Chip, Input, Row, Screen, colors, styles } from '../components/ui';
import { useAuth } from '../lib/auth';
import { MAX_SELF_ADOPTIONS, nearbyLandmark, needsWalkers, orderForChoosing, walkerLabel } from '../lib/beachChoice';
import { adoptBeach, fetchWalkerCounts, leaveBeach } from '../lib/beachChoiceClient';
import { formatDistance, nearestBeaches } from '../lib/geo';
import { useLocalQuery } from '../lib/hooks';
import { ensureLocationPermission } from '../lib/location';
import { loadMyBeaches } from '../lib/myBeaches';
import { listBeaches } from '../lib/repo';
import type { Beach } from '../lib/types';

const SHOW_AT_ONCE = 40;

export default function ChooseBeaches() {
  const { session } = useAuth();
  const { data: beaches = [] } = useLocalQuery(listBeaches);
  const { data: myBeaches = [] } = useLocalQuery(loadMyBeaches);
  const [counts, setCounts] = useState<Map<string, number> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [q, setQ] = useState('');
  const [onlyNeeding, setOnlyNeeding] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [view, setView] = useState<'list' | 'map'>('list');

  const loadCounts = useCallback(async () => {
    setLoadError(null);
    try {
      setCounts(await fetchWalkerCounts());
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    // Initial load of walker counts from the server.
    fetchWalkerCounts()
      .then(setCounts)
      .catch((e: Error) => setLoadError(e.message));
    (async () => {
      if ((await ensureLocationPermission()) !== 'granted') return;
      const last = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 });
      const loc = last ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
      setPos({ lat: loc.coords.latitude, lng: loc.coords.longitude });
    })().catch(() => undefined);
  }, []);

  const mineIds = useMemo(() => new Set(myBeaches.map((m) => m.beach.id)), [myBeaches]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const withDist = pos
      ? nearestBeaches(beaches, pos.lat, pos.lng, beaches.length)
      : beaches.map((beach) => ({ beach, distance: NaN }));
    const items = withDist
      .filter(({ beach }) => !mineIds.has(beach.id))
      .filter(({ beach }) => !needle || `${beach.name} ${beach.town ?? ''} ${nearbyLandmark(beach, beaches) ?? ''}`.toLowerCase().includes(needle))
      .map(({ beach, distance }) => ({ beach, distance, walkers: counts?.get(beach.id) ?? 0 }))
      .filter((x) => !onlyNeeding || needle || needsWalkers(x.walkers));
    return orderForChoosing(items);
  }, [beaches, pos, q, mineIds, counts, onlyNeeding]);

  if (!session) return <Redirect href="/sign-in" />;

  const atLimit = myBeaches.length >= MAX_SELF_ADOPTIONS;

  const choose = (beach: Beach, walkers: number) => {
    if (atLimit) {
      Alert.alert('You have 3 beaches', 'Leave one of your beaches before choosing another.');
      return;
    }
    Alert.alert(
      `Walk ${beach.name}?`,
      `${nearbyLandmark(beach, beaches) ? `${nearbyLandmark(beach, beaches)}. ` : ''}You'll be asked to walk it about once a month. ${walkers ? `You'll share it with ${walkers} other volunteer${walkers === 1 ? '' : 's'}.` : 'You would be its first walker.'}`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Choose this beach',
          onPress: async () => {
            setBusyId(beach.id);
            try {
              await adoptBeach(beach.id);
              await loadCounts();
            } catch (e) {
              Alert.alert('Could not choose this beach', (e as Error).message);
            } finally {
              setBusyId(null);
            }
          },
        },
      ],
    );
  };

  const leave = (beach: Beach) => {
    Alert.alert(
      `Stop walking ${beach.name}?`,
      'It will no longer be one of your beaches. Surveys you already sent are kept.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Leave beach',
          style: 'destructive',
          onPress: async () => {
            setBusyId(beach.id);
            try {
              await leaveBeach(beach.id);
              await loadCounts();
            } catch (e) {
              Alert.alert('Could not leave this beach', (e as Error).message);
            } finally {
              setBusyId(null);
            }
          },
        },
      ],
    );
  };

  const shown = list.slice(0, SHOW_AT_ONCE);
  // The map shows what the filters allow, plus your own beaches in blue.
  const mapItems = [
    ...myBeaches.map(({ beach, adopters }) => ({ beach, walkers: adopters, mine: true })),
    ...list.map(({ beach, walkers }) => ({ beach, walkers, mine: false })),
  ];

  return (
    <Screen>
      <Text style={styles.body}>
        Choose up to {MAX_SELF_ADOPTIONS} beaches you can walk about once a month. Each beach needs 2 or 3 regular
        walkers so Wildcare can cover the whole coast.
      </Text>

      <Card title="Your beaches">
        {myBeaches.length ? (
          myBeaches.map(({ beach, label }) => (
            <View key={beach.id} style={{ paddingVertical: 10, borderTopWidth: 1, borderColor: colors.line, gap: 6 }}>
              <Text style={styles.body}>{beach.name}</Text>
              <Text style={styles.muted}>{label}</Text>
              <Button title="Leave this beach" kind="danger" busy={busyId === beach.id} onPress={() => leave(beach)} />
            </View>
          ))
        ) : (
          <Text style={styles.muted}>You haven’t chosen a beach yet.</Text>
        )}
      </Card>

      <Card title="Choose a beach">
        {loadError ? (
          <>
            <Banner kind="error">{loadError}</Banner>
            <Button title="Try again" kind="secondary" onPress={loadCounts} />
          </>
        ) : null}
        {atLimit ? <Banner>You have {MAX_SELF_ADOPTIONS} beaches. Leave one to choose another.</Banner> : null}
        <Input placeholder="Search beach or town" value={q} onChangeText={setQ} accessibilityLabel="Search beaches" />
        <Row>
          <Chip label="Needs walkers" selected={onlyNeeding} onPress={() => setOnlyNeeding(true)} />
          <Chip label="All beaches" selected={!onlyNeeding} onPress={() => setOnlyNeeding(false)} />
        </Row>
        <Row>
          <Chip label="List" selected={view === 'list'} onPress={() => setView('list')} />
          <Chip label="Map" selected={view === 'map'} onPress={() => setView('map')} />
        </Row>
        {view === 'map' ? (
          counts ? (
            <BeachMap items={mapItems} allBeaches={beaches} position={pos} busy={busyId !== null} onChoose={choose} />
          ) : (
            <Text style={styles.muted}>Loading how many walkers each beach has…</Text>
          )
        ) : null}
        {view === 'list' ? (
          <Text style={styles.muted}>
            {counts ? 'Beaches that need walkers come first' : 'Loading how many walkers each beach has…'}
            {pos ? ', then nearest.' : '.'}
          </Text>
        ) : null}
        {view === 'list' && shown.map(({ beach, walkers, distance }) => (
          <Pressable
            key={beach.id}
            accessibilityRole="button"
            accessibilityHint="Choose this as one of your beaches"
            disabled={!counts || busyId !== null}
            onPress={() => choose(beach, walkers)}
            style={({ pressed }) => [
              { paddingVertical: 10, borderTopWidth: 1, borderColor: colors.line },
              pressed && { opacity: 0.6 },
              (!counts || busyId === beach.id) && { opacity: 0.5 },
            ]}
          >
            <Text style={styles.body}>{beach.name}</Text>
            {nearbyLandmark(beach, beaches) ? <Text style={styles.muted}>{nearbyLandmark(beach, beaches)}</Text> : null}
            <Text style={{ color: needsWalkers(walkers) ? colors.warnInk : colors.muted, fontWeight: needsWalkers(walkers) ? '700' : '400' }}>
              {walkerLabel(walkers)}
            </Text>
            <Text style={styles.muted}>
              {[beach.town, beach.ownership === 'private' ? 'Private: stay along the shoreline' : null, Number.isFinite(distance) ? formatDistance(distance) : null]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </Pressable>
        ))}
        {view === 'list' && list.length > shown.length ? (
          <Text style={styles.muted}>Showing {shown.length} of {list.length}. Search to find others.</Text>
        ) : null}
        {!list.length && counts ? <Text style={styles.muted}>No beaches match.</Text> : null}
      </Card>
    </Screen>
  );
}
