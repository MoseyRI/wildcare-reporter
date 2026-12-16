// Species picker: recent and common first, search by any name or 4-letter
// code, or narrow down COASST-style by foot type, then family.
import { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalQuery } from '../lib/hooks';
import { listSpecies, listSpeciesUsage } from '../lib/repo';
import { quickPicks, searchSpecies } from '../lib/speciesSearch';
import type { Species } from '../lib/types';
import { Button, Chip, Input, Row, colors, styles } from './ui';

const FOOT_LABELS: Record<string, string> = {
  webbed: 'Webbed',
  lobed: 'Lobed',
  semipalmated: 'Semipalmated',
  totipalmate: 'Totipalmate',
  perching: 'Perching',
  raptor: 'Raptor',
  other: 'Other',
};

export function SpeciesPicker({
  visible,
  onClose,
  onPick,
}: {
  visible: boolean;
  onClose: () => void;
  onPick: (s: Species) => void;
}) {
  const { data: all = [] } = useLocalQuery(listSpecies);
  const { data: usage = [] } = useLocalQuery(listSpeciesUsage);
  const [q, setQ] = useState('');
  const [foot, setFoot] = useState<string | null>(null);
  const [family, setFamily] = useState<string | null>(null);

  const groups = all.filter((s) => s.is_group);
  const { recent, common } = useMemo(() => quickPicks(all, usage), [all, usage]);
  const feet = useMemo(() => [...new Set(all.map((s) => s.foot_type).filter((x): x is string => !!x))], [all]);
  const families = useMemo(
    () => [...new Set(all.filter((s) => !foot || s.foot_type === foot).map((s) => s.family).filter((x): x is string => !!x))].sort(),
    [all, foot],
  );

  const filtered = useMemo(() => {
    let list = all.filter((s) => !s.is_group);
    if (foot) list = list.filter((s) => s.foot_type === foot);
    if (family) list = list.filter((s) => s.family === family);
    return searchSpecies(list, q);
  }, [all, q, foot, family]);

  const browsing = !q && !foot && !family;

  const pick = (s: Species) => {
    onPick(s);
    setQ('');
    setFoot(null);
    setFamily(null);
  };

  const item = (s: Species) => (
    <Pressable
      key={s.id}
      onPress={() => pick(s)}
      accessibilityRole="button"
      style={({ pressed }) => [
        { paddingVertical: 12, paddingHorizontal: 8, borderBottomWidth: 1, borderColor: colors.line },
        pressed && { backgroundColor: '#e8eef2' },
      ]}
    >
      <Text style={{ fontSize: 18, color: colors.ink }}>
        {s.common_name}
        {s.alpha_code ? <Text style={{ color: colors.muted }}>  {s.alpha_code}</Text> : null}
      </Text>
      {s.scientific_name ? <Text style={[styles.muted, { fontStyle: 'italic' }]}>{s.scientific_name}</Text> : null}
    </Pressable>
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet">
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={{ padding: 16, gap: 10 }}>
          <Row>
            <Text style={[styles.h1, { flex: 1 }]}>Species</Text>
            <Button title="Close" kind="secondary" onPress={onClose} />
          </Row>
          <Input
            placeholder="Search name or code (e.g. GBBG)"
            value={q}
            onChangeText={setQ}
            autoCorrect={false}
            autoCapitalize="none"
            accessibilityLabel="Search species"
          />
          <Text style={styles.label}>Not sure? Pick a group</Text>
          <Row>
            {groups.map((g) => (
              <Chip key={g.id} label={g.common_name} selected={false} onPress={() => pick(g)} />
            ))}
          </Row>
          {feet.length ? (
            <>
              <Text style={styles.label}>Foot type</Text>
              <Row>
                {feet.map((f) => (
                  <Chip
                    key={f}
                    label={FOOT_LABELS[f] ?? f}
                    selected={foot === f}
                    onPress={() => {
                      setFoot(foot === f ? null : f);
                      setFamily(null);
                    }}
                  />
                ))}
              </Row>
            </>
          ) : null}
          {foot && families.length ? (
            <>
              <Text style={styles.label}>Family</Text>
              <Row>
                {families.map((f) => (
                  <Chip key={f} label={f} selected={family === f} onPress={() => setFamily(family === f ? null : f)} />
                ))}
              </Row>
            </>
          ) : null}
        </View>
        <FlatList
          style={{ flex: 1, backgroundColor: '#fff' }}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            browsing && (recent.length || common.length) ? (
              <View>
                {recent.length ? <Text style={[styles.label, { padding: 8 }]}>Your recent picks</Text> : null}
                {recent.map(item)}
                {common.length ? <Text style={[styles.label, { padding: 8 }]}>You report these most</Text> : null}
                {common.map(item)}
                <Text style={[styles.label, { padding: 8 }]}>All species</Text>
              </View>
            ) : undefined
          }
          data={filtered}
          keyExtractor={(s) => s.id}
          renderItem={({ item: s }) => item(s)}
          ListEmptyComponent={<Text style={[styles.muted, { padding: 16 }]}>No match. Try a group above.</Text>}
        />
      </SafeAreaView>
    </Modal>
  );
}
