// "Suggest species from photos": shows up to 3 likely species from Claude
// (via the suggest-species Edge Function). Nothing is set until the volunteer
// taps "Use this", and they still choose Sure / Not sure themselves.
import { useState } from 'react';
import { Text, View } from 'react-native';
import { requestSuggestions, SuggestError } from '../lib/suggestClient';
import { CONFIDENCE_LABEL, onlyGuesses, type SpeciesSuggestion, type SuggestResult } from '../lib/suggestions';
import type { LocalPhoto } from '../lib/types';
import { Banner, Button, colors, styles } from './ui';

export function SuggestSpecies({
  birdId,
  photos,
  currentSpeciesId,
  onUse,
  onPickGroup,
}: {
  birdId: string;
  photos: LocalPhoto[];
  currentSpeciesId: string | null;
  onUse: (s: SpeciesSuggestion) => void;
  onPickGroup: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SuggestResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ask = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult(await requestSuggestions(birdId, photos));
    } catch (e) {
      setResult(null);
      setError(e instanceof SuggestError ? e.message : 'Suggestions are not available right now. Pick the species yourself.');
    } finally {
      setBusy(false);
    }
  };

  if (!photos.length) {
    return <Text style={styles.help}>Add photos to get species suggestions.</Text>;
  }

  return (
    <View style={{ gap: 8 }}>
      <Button
        title={result ? 'Ask again' : 'Suggest species from photos'}
        kind="secondary"
        busy={busy}
        disabled={busy}
        onPress={ask}
        accessibilityHint="Sends small copies of this bird's photos, without location, for an AI suggestion. Needs a connection."
      />
      {error ? <Banner kind="warn">{error}</Banner> : null}
      {result ? (
        <View style={{ gap: 8 }}>
          {result.suggestions.map((s, i) => (
            <View key={s.species_id} style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 8, padding: 10, gap: 4 }}>
              <Text style={styles.body}>
                {i + 1}. {s.common_name} <Text style={{ color: colors.muted }}>({CONFIDENCE_LABEL[s.confidence]})</Text>
              </Text>
              {s.reason ? <Text style={styles.help}>{s.reason}</Text> : null}
              {s.species_id === currentSpeciesId ? (
                <Text style={{ color: colors.okInk }}>Picked</Text>
              ) : (
                <Button title="Use this" kind="secondary" onPress={() => onUse(s)} />
              )}
            </View>
          ))}
          {result.note ? <Text style={styles.help}>{result.note}</Text> : null}
          {onlyGuesses(result) ? (
            <Button title="Not sure, pick a group" kind="secondary" onPress={onPickGroup} />
          ) : null}
          <Text style={styles.help}>Suggestions can be wrong. Check the bird against the reason before you use one.</Text>
        </View>
      ) : null}
    </View>
  );
}
