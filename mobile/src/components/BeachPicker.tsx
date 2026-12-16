import { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatDistance, nearestBeaches } from '../lib/geo';
import type { Beach } from '../lib/types';
import { Button, Input, Row, colors, styles } from './ui';

export function BeachPicker({
  visible,
  beaches,
  position,
  adoptedIds,
  onClose,
  onPick,
}: {
  visible: boolean;
  beaches: Beach[];
  position: { lat: number; lng: number } | null;
  adoptedIds?: Set<string>;
  onClose: () => void;
  onPick: (b: Beach) => void;
}) {
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const withDist = position
      ? nearestBeaches(beaches, position.lat, position.lng, beaches.length)
      : beaches.map((beach) => ({ beach, distance: NaN }));
    const found = needle
      ? withDist.filter(({ beach }) => `${beach.name} ${beach.town ?? ''}`.toLowerCase().includes(needle))
      : withDist;
    // Adopted beaches first, then the rest in the same order.
    const mine = (x: { beach: Beach }) => (adoptedIds?.has(x.beach.id) ? 0 : 1);
    return [...found].sort((a, b) => mine(a) - mine(b));
  }, [beaches, position, q, adoptedIds]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet">
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={{ padding: 16, gap: 10 }}>
          <Row>
            <Text style={[styles.h1, { flex: 1 }]}>Beach</Text>
            <Button title="Close" kind="secondary" onPress={onClose} />
          </Row>
          <Input placeholder="Search beach or town" value={q} onChangeText={setQ} accessibilityLabel="Search beaches" />
          <Text style={styles.muted}>{position ? 'Nearest first.' : 'No GPS fix yet, so the list is alphabetical.'}</Text>
        </View>
        <FlatList
          style={{ flex: 1, backgroundColor: '#fff' }}
          keyboardShouldPersistTaps="handled"
          data={list}
          keyExtractor={(x) => x.beach.id}
          renderItem={({ item: { beach, distance } }) => (
            <Pressable
              onPress={() => {
                onPick(beach);
                setQ('');
              }}
              accessibilityRole="button"
              style={({ pressed }) => [
                { padding: 12, borderBottomWidth: 1, borderColor: colors.line },
                pressed && { backgroundColor: '#e8eef2' },
              ]}
            >
              <Text style={{ fontSize: 18, color: colors.ink }}>{beach.name}</Text>
              <Text style={styles.muted}>
                {[adoptedIds?.has(beach.id) ? 'Your beach' : null, beach.town, beach.ownership === 'private' ? 'Private: stay along the shoreline' : null, Number.isFinite(distance) ? formatDistance(distance) : null]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </Pressable>
          )}
        />
      </SafeAreaView>
    </Modal>
  );
}
