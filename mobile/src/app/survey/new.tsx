import * as Location from 'expo-location';
import { Redirect, router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Text } from 'react-native';
import { BeachPicker } from '../../components/BeachPicker';
import { SafetyNotice } from '../../components/SafetyNotice';
import { Banner, Button, Card, Help, Input, Label, Screen, styles } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { formatDistance, nearestBeaches } from '../../lib/geo';
import { useLocalQuery } from '../../lib/hooks';
import { ensureLocationPermission } from '../../lib/location';
import { getCachedSettings } from '../../lib/refData';
import { createSurvey, getFields, listBeaches } from '../../lib/repo';
import type { Beach } from '../../lib/types';

export default function NewSurvey() {
  const { session, profile } = useAuth();
  const { data: beaches = [] } = useLocalQuery(listBeaches);
  const { data: settings } = useLocalQuery(getCachedSettings);
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [beach, setBeach] = useState<Beach | null>(null);
  const [picking, setPicking] = useState(false);
  const [others, setOthers] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      // Asked once for the whole app, before the first bird.
      if ((await ensureLocationPermission()) !== 'granted') return;
      const last = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 });
      const loc = last ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
      setPos({ lat: loc.coords.latitude, lng: loc.coords.longitude });
    })().catch(() => undefined);
  }, []);

  const nearest = useMemo(() => (pos ? nearestBeaches(beaches, pos.lat, pos.lng, 1)[0] : undefined), [beaches, pos]);
  // Suggest the nearest beach within 3 km until the volunteer picks one.
  const chosen = beach ?? (nearest && nearest.distance < 3000 ? nearest.beach : null);

  if (!session) return <Redirect href="/sign-in" />;

  const protocol = settings?.current_protocol_version_id;

  const start = async () => {
    if (!protocol) return setError('The survey form has not downloaded yet. Connect once, then try again.');
    if (!chosen) return setError('Pick the beach you are walking.');
    const fields = await getFields(protocol, 'survey');
    if (!fields.length) return setError('The survey form has not downloaded yet. Connect once, then try again.');
    setBusy(true);
    const names = [profile?.full_name ?? '', ...others.split(',')].map((n) => n.trim()).filter((n) => n.length > 0).map((n) => n.slice(0, 100)).slice(0, 10);
    const id = await createSurvey({ protocolVersionId: protocol, beachId: chosen.id, participants: names });
    setBusy(false);
    router.replace(`/survey/${id}`);
  };

  return (
    <Screen>
      <SafetyNotice outbreak={settings?.outbreak_mode} />
      {error ? <Banner kind="error">{error}</Banner> : null}
      <Card title="Beach">
        {chosen ? (
          <>
            <Text style={styles.body}>{chosen.name}</Text>
            <Text style={styles.muted}>
              {[chosen.town, nearest?.beach.id === chosen.id ? `${formatDistance(nearest.distance)} away` : null].filter(Boolean).join(' · ')}
            </Text>
            {chosen.ownership === 'private' ? (
              <Banner>Private beach: stay along the shoreline below the high-water line.</Banner>
            ) : null}
          </>
        ) : (
          <Text style={styles.muted}>{pos ? 'No beach close by. Pick one from the list.' : 'Pick the beach you are walking.'}</Text>
        )}
        <Button title={chosen ? 'Change beach' : 'Pick beach'} kind="secondary" onPress={() => setPicking(true)} />
      </Card>
      <Card title="Who is walking">
        <Text style={styles.body}>{profile?.full_name ?? 'You'}</Text>
        <Label>Others with you</Label>
        <Input value={others} onChangeText={setOthers} placeholder="Names, separated by commas" maxLength={600} accessibilityLabel="Other participants" />
        <Help>Up to 10 people in all.</Help>
      </Card>
      <Button title="Start survey" onPress={start} busy={busy} accessibilityHint="Records the start time now" />
      <BeachPicker
        visible={picking}
        beaches={beaches}
        position={pos}
        onClose={() => setPicking(false)}
        onPick={(b) => {
          setBeach(b);
          setPicking(false);
        }}
      />
    </Screen>
  );
}
