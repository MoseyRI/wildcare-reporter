import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Text } from 'react-native';
import { DynamicForm } from '../../components/DynamicForm';
import { LocationCard, type GpsFix } from '../../components/LocationCard';
import { PhotoException } from '../../components/PhotoException';
import { PhotoSection } from '../../components/PhotoSection';
import { SpeciesPicker } from '../../components/SpeciesPicker';
import { SuggestSpecies } from '../../components/SuggestSpecies';
import { Banner, Button, Card, Chip, Input, Label, Row, Screen, ToggleRow, colors, styles } from '../../components/ui';
import { useLocalQuery } from '../../lib/hooks';
import { validateForm } from '../../lib/forms';
import { birdProblems, TAG_PATTERN } from '../../lib/payload';
import { getCachedSettings } from '../../lib/refData';
import {
  createBird,
  deleteBird,
  getBird,
  getFields,
  getSpecies,
  getSpeciesName,
  getSurvey,
  listPhotos,
  recordSpeciesUse,
  updateBird,
  updateBirdFix,
} from '../../lib/repo';
import type { SpeciesSuggestion } from '../../lib/suggestions';
import type { FormData, FormValue, LocalBird } from '../../lib/types';

async function loadBird(id: string) {
  const bird = await getBird(id);
  if (!bird) return null;
  const survey = await getSurvey(bird.survey_id);
  if (!survey) return null;
  const [photos, fields, speciesName, settings] = await Promise.all([
    listPhotos(id),
    getFields(survey.protocol_version_id, 'bird'),
    getSpeciesName(bird.species_id),
    getCachedSettings(),
  ]);
  return { bird, survey, photos, fields, speciesName, settings };
}

export default function BirdScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data } = useLocalQuery(() => loadBird(id), id);

  if (data === undefined) return null;
  if (data === null) {
    return (
      <Screen>
        <Banner kind="error">This bird is no longer on this phone.</Banner>
      </Screen>
    );
  }

  return <BirdBody key={data.bird.id} {...data} />;
}

type Loaded = NonNullable<Awaited<ReturnType<typeof loadBird>>>;

function BirdBody({ bird, survey, photos, fields, speciesName, settings }: Loaded) {
  const [form, setForm] = useState<FormData>(bird.data);
  const [tag, setTag] = useState(bird.tag_number ?? '');
  const [tagPart, setTagPart] = useState(bird.tag_body_part ?? '');
  const [picking, setPicking] = useState(false);
  const [showProblems, setShowProblems] = useState(false);
  const editable = survey.status === 'draft';
  const problems = birdProblems({ ...bird, data: form }, photos, fields);
  // Shown next to each field once the volunteer tries to finish.
  const fieldErrors = showProblems
    ? Object.fromEntries(validateForm(fields, form, bird.photo_only).map((e) => [e.key, e.message]))
    : undefined;
  const patch = (p: Partial<LocalBird>) => updateBird(bird.id, p);

  const setField = (key: string, v: FormValue) => {
    const next = { ...form, [key]: v };
    setForm(next);
    patch({ data: next });
  };

  const onFix = (f: GpsFix) => updateBirdFix(bird.id, f);

  const done = (thenAddAnother: boolean) => {
    if (problems.length) {
      setShowProblems(true);
      if (!thenAddAnother) {
        const list = problems.slice(0, 6).map((p) => `• ${p}`).join('\n') + (problems.length > 6 ? `\n…and ${problems.length - 6} more` : '');
        Alert.alert('Not finished yet', `This bird is saved on the phone. Still needed:\n\n${list}\n\nMissing answers are marked in red below.`, [
          { text: 'Keep editing', style: 'cancel' },
          { text: 'Back to survey', onPress: () => router.back() },
        ]);
      }
      return;
    }
    if (thenAddAnother) {
      createBird(survey.id, bird.species_id).then((next) => router.replace(`/bird/${next}`));
    } else {
      router.back();
    }
  };

  const remove = () =>
    Alert.alert(`Delete bird ${bird.bird_number}?`, 'Its photos are deleted from this phone too.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteBird(bird.id);
          router.back();
        },
      },
    ]);

  const useSuggestion = async (s: SpeciesSuggestion) => {
    const sp = await getSpecies(s.species_id);
    if (!sp) {
      Alert.alert('Not on this phone yet', 'This species is not in the list on your phone. Pick it from the list instead.');
      return;
    }
    patch({ species_id: sp.id, ...(sp.is_group ? { species_confident: false } : {}) });
    recordSpeciesUse(sp.id);
  };

  const tagOk = !tag || TAG_PATTERN.test(tag);

  return (
    <Screen>
      <Stack.Screen options={{ title: `Bird ${bird.bird_number}` }} />
      {!editable ? <Banner kind="ok">This survey has been submitted, so this bird is read-only here.</Banner> : null}

      <LocationCard
        fix={bird.gps_lat != null && bird.gps_lng != null && bird.gps_captured_at
          ? { gps_lat: bird.gps_lat, gps_lng: bird.gps_lng, gps_accuracy_m: bird.gps_accuracy_m, gps_captured_at: bird.gps_captured_at }
          : null}
        point={bird.lat != null && bird.lng != null ? { lat: bird.lat, lng: bird.lng } : null}
        editable={editable}
        onFix={onFix}
        onAdjust={(lat, lng) => patch({ lat, lng })}
      />

      <Card title="Species">
        <Text style={styles.body}>{speciesName ?? 'Not picked yet'}</Text>
        {editable ? <Button title={speciesName ? 'Change species' : 'Pick species'} kind="secondary" onPress={() => setPicking(true)} /> : null}
        {editable ? (
          <SuggestSpecies
            birdId={bird.id}
            photos={photos}
            currentSpeciesId={bird.species_id}
            onUse={useSuggestion}
            onPickGroup={() => setPicking(true)}
          />
        ) : null}
        <Label>How sure are you?</Label>
        <Row>
          <Chip label="Sure" selected={bird.species_confident} onPress={() => editable && patch({ species_confident: true })} />
          <Chip label="Not sure" selected={!bird.species_confident} onPress={() => editable && patch({ species_confident: false })} />
        </Row>
      </Card>

      <Card title="Tag">
        <ToggleRow
          label="Refound (already tagged)"
          value={bird.refound}
          onChange={(v) => patch({ refound: v })}
          disabled={!editable}
          help="Turn on if the bird already has a COASST tag, and enter its number."
        />
        <Label required={bird.refound}>Tag number</Label>
        <Input
          value={tag}
          onChangeText={(t) => {
            const v = t.toUpperCase().slice(0, 20);
            setTag(v);
            patch({ tag_number: v || null });
          }}
          autoCapitalize="characters"
          autoCorrect={false}
          editable={editable}
          accessibilityLabel="Tag number"
        />
        {!tagOk ? <Text style={{ color: colors.danger }}>Letters, numbers and dashes only.</Text> : null}
        <Label>Body part tagged</Label>
        <Input
          value={tagPart}
          onChangeText={(t) => {
            setTagPart(t);
            patch({ tag_body_part: t.trim() ? t.slice(0, 40) : null });
          }}
          maxLength={40}
          editable={editable}
          accessibilityLabel="Body part tagged"
        />
      </Card>

      <PhotoSection birdId={bird.id} photos={photos} editable={editable} />
      {editable || bird.photo_exception !== null ? (
        <PhotoException value={bird.photo_exception} editable={editable} onChange={(v) => patch({ photo_exception: v })} />
      ) : null}

      {settings.outbreak_mode || bird.photo_only ? (
        <Card>
          <ToggleRow
            label="Photo-only record"
            value={bird.photo_only}
            onChange={(v) => patch({ photo_only: v })}
            disabled={!editable}
            help="During an avian flu outbreak you can skip tagging and measuring. Photos and species are still needed."
          />
        </Card>
      ) : null}

      <Text style={styles.h1}>Details</Text>
      <DynamicForm fields={fields} data={form} onChange={setField} errors={fieldErrors} relaxed={bird.photo_only} disabled={!editable} />

      {showProblems && problems.length ? (
        <Banner kind="error">
          {problems.map((p, i) => (
            <Text key={i} style={{ color: colors.danger }}>
              • {p}
            </Text>
          ))}
        </Banner>
      ) : null}

      {editable ? (
        <>
          <Button title="Done with this bird" onPress={() => done(false)} />
          <Button title="Save and add another" kind="secondary" onPress={() => done(true)} accessibilityHint="Starts the next bird with the same species" />
          <Button title="Delete bird" kind="danger" onPress={remove} />
        </>
      ) : null}

      <SpeciesPicker
        visible={picking}
        onClose={() => setPicking(false)}
        onPick={(s) => {
          patch({ species_id: s.id, ...(s.is_group ? { species_confident: false } : {}) });
          recordSpeciesUse(s.id);
          setPicking(false);
        }}
      />
    </Screen>
  );
}
