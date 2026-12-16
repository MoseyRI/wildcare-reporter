import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, Text } from 'react-native';
import { BeachPicker } from '../../components/BeachPicker';
import { DynamicForm } from '../../components/DynamicForm';
import { SafetyNotice } from '../../components/SafetyNotice';
import { Banner, Button, Card, Help, Input, Label, Screen, colors, styles } from '../../components/ui';
import { formatDate, formatTime, localDate, minutesBetween } from '../../lib/dates';
import { useLocalQuery } from '../../lib/hooks';
import { loadMyBeaches } from '../../lib/myBeaches';
import { surveyProblems } from '../../lib/payload';
import { getCachedSettings } from '../../lib/refData';
import {
  createBird,
  deleteSurvey,
  getBeach,
  getFields,
  getSpeciesName,
  getSurvey,
  isEditable,
  listBeaches,
  listBirds,
  photosForSurvey,
  setSurveyStatus,
  updateSurvey,
} from '../../lib/repo';
import { syncNow } from '../../lib/sync';
import type { Beach, FormData, FormValue } from '../../lib/types';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

async function loadSurvey(id: string) {
  const survey = await getSurvey(id);
  if (!survey) return null;
  const [beach, birds, photos, surveyFields, birdFields, settings] = await Promise.all([
    getBeach(survey.beach_id),
    listBirds(id),
    photosForSurvey(id),
    getFields(survey.protocol_version_id, 'survey'),
    getFields(survey.protocol_version_id, 'bird'),
    getCachedSettings(),
  ]);
  const names = await Promise.all(birds.map((b) => getSpeciesName(b.species_id)));
  return { survey, beach, birds, photos, surveyFields, birdFields, settings, names };
}

export default function SurveyScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data } = useLocalQuery(() => loadSurvey(id), id);
  const { data: beaches = [] } = useLocalQuery(listBeaches);
  if (data === undefined) return null;
  if (data === null) {
    return (
      <Screen>
        <Banner kind="error">This survey is no longer on this phone.</Banner>
      </Screen>
    );
  }

  return <SurveyBody key={data.survey.id} {...data} beaches={beaches} />;
}

type Loaded = NonNullable<Awaited<ReturnType<typeof loadSurvey>>>;

function SurveyBody({ survey, beach, birds, photos, surveyFields, birdFields, settings, names, beaches }: Loaded & { beaches: Beach[] }) {
  const { data: myBeaches = [] } = useLocalQuery(loadMyBeaches);
  const [form, setForm] = useState<FormData>(survey.data);
  const [date, setDate] = useState(survey.survey_date);
  const [pickBeach, setPickBeach] = useState(false);
  const [showProblems, setShowProblems] = useState(false);
  const [busy, setBusy] = useState(false);
  const editable = isEditable(survey);
  const isDraft = survey.status === 'draft';
  const hasField = (k: string) => surveyFields.some((f) => f.key === k);
  const problems = surveyProblems({ ...survey, ended_at: survey.ended_at ?? new Date().toISOString(), data: form }, birds, photos, surveyFields, birdFields);

  const setField = (key: string, v: FormValue) => {
    const next = { ...form, [key]: v };
    setForm(next);
    updateSurvey(survey.id, { data: next });
  };

  const turnaround = () => {
    const now = new Date().toISOString();
    const next = hasField('travel_out_min') ? { ...form, travel_out_min: minutesBetween(survey.started_at, now) } : form;
    setForm(next);
    updateSurvey(survey.id, { turnaround_at: now, data: next });
  };

  // Ending fills in the end time, and travel time back when there was a turnaround.
  const endValues = () => {
    const now = new Date().toISOString();
    const next =
      survey.turnaround_at && hasField('travel_back_min')
        ? { ...form, travel_back_min: minutesBetween(survey.turnaround_at, now) }
        : form;
    return { ended_at: now, data: next };
  };

  const end = async () => {
    const v = endValues();
    setForm(v.data);
    await updateSurvey(survey.id, v);
  };

  const saveDate = (v: string) => {
    setDate(v);
    if (DATE.test(v) && v <= localDate() && v >= '2000-01-01') updateSurvey(survey.id, { survey_date: v });
  };

  const finishSubmit = async (ended: { ended_at: string | null; data: FormData }) => {
    const found = surveyProblems({ ...survey, ...ended }, birds, photos, surveyFields, birdFields);
    if (found.length) {
      setShowProblems(true);
      return;
    }
    setBusy(true);
    await setSurveyStatus(survey.id, 'waiting', { attempts: 0, submitted_at: new Date().toISOString() });
    setBusy(false);
    syncNow().catch(() => undefined);
    Alert.alert('Saved, will upload', birds.length ? `${birds.length} bird${birds.length === 1 ? '' : 's'} recorded.` : 'Zero-find survey recorded. Thank you!');
    router.replace('/');
  };

  const submit = () => {
    if (survey.ended_at) {
      finishSubmit({ ended_at: survey.ended_at, data: form });
      return;
    }
    // Not ended yet: offer to end it now, so nobody has to scroll back up.
    Alert.alert('Done walking?', 'The time you stopped walking will be recorded as now, and the survey submitted.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Submit',
        onPress: async () => {
          const v = endValues();
          setForm(v.data);
          await updateSurvey(survey.id, v);
          await finishSubmit(v);
        },
      },
    ]);
  };

  const reopen = () =>
    Alert.alert('Edit this survey?', 'It will stop uploading until you submit it again.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Edit', onPress: () => setSurveyStatus(survey.id, 'draft', { attempts: 0 }) },
    ]);

  const remove = () =>
    Alert.alert('Delete this survey?', 'It and its photos are removed from this phone for good.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteSurvey(survey.id);
          router.replace('/');
        },
      },
    ]);

  const addBird = async () => {
    const birdId = await createBird(survey.id);
    router.push(`/bird/${birdId}`);
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: beach?.name ?? 'Survey' }} />
      {survey.status === 'uploaded' ? <Banner kind="ok">Uploaded. Changes now go through Wildcare staff.</Banner> : null}
      {survey.status === 'waiting' || survey.status === 'uploading' ? <Banner kind="ok">Saved, will upload.</Banner> : null}
      {survey.status === 'failed' ? <Banner kind="error">{`Upload failed, will retry. ${survey.last_error ?? ''}`}</Banner> : null}
      {isDraft ? <SafetyNotice outbreak={settings.outbreak_mode} /> : null}

      <Card title="Survey">
        <Text style={styles.body}>{beach?.name ?? 'No beach picked'}</Text>
        {beach?.ownership === 'private' ? <Banner>Private beach: stay along the shoreline.</Banner> : null}
        {isDraft ? <Button title="Change beach" kind="secondary" onPress={() => setPickBeach(true)} /> : null}
        <Label>Date</Label>
        {isDraft ? (
          <Input value={date} onChangeText={saveDate} placeholder="YYYY-MM-DD" maxLength={10} accessibilityLabel="Survey date" />
        ) : (
          <Text style={styles.body}>{formatDate(survey.survey_date)}</Text>
        )}
        <Text style={styles.body}>
          Started {formatTime(survey.started_at)}
          {survey.turnaround_at ? ` · Turned around ${formatTime(survey.turnaround_at)}` : ''}
          {survey.ended_at ? ` · Ended ${formatTime(survey.ended_at)}` : ''}
        </Text>
        <Text style={styles.muted}>With: {survey.participant_names.join(', ') || '–'}</Text>
        {survey.beach_id && !myBeaches.some((m) => m.beach.id === survey.beach_id) ? (
          <Text style={styles.muted}>Incidental survey: not one of your adopted beaches.</Text>
        ) : null}
        {isDraft && !survey.ended_at && !survey.turnaround_at ? <Button title="Turnaround" kind="secondary" onPress={turnaround} /> : null}
        {isDraft && !survey.ended_at ? (
          <>
            <Button title="Done walking" kind="secondary" onPress={end} accessibilityHint="Records the time you stopped walking. Does not submit." />
            <Help>Tap when you stop walking, to record the time. This does not submit; you submit at the bottom.</Help>
          </>
        ) : null}
        {isDraft && survey.ended_at ? (
          <>
            <Banner>Walk finished, not submitted yet. Fill in the beach conditions below, then tap “Submit survey”.</Banner>
            <Button title="Still walking? Undo" kind="secondary" onPress={() => updateSurvey(survey.id, { ended_at: null })} />
          </>
        ) : null}
      </Card>

      <Card title={`Birds found: ${birds.length}`}>
        {birds.map((b, i) => (
          <Pressable
            key={b.id}
            accessibilityRole="button"
            onPress={() => router.push(`/bird/${b.id}`)}
            style={({ pressed }) => [{ paddingVertical: 10, borderTopWidth: 1, borderColor: colors.line }, pressed && { opacity: 0.6 }]}
          >
            <Text style={styles.body}>
              Bird {b.bird_number}: {names[i] ?? 'species not picked'}
              {b.tag_number ? ` · tag ${b.tag_number}` : ''}
            </Text>
            <Text style={styles.muted}>{(photos.get(b.id) ?? []).length} photos</Text>
          </Pressable>
        ))}
        {!birds.length ? <Text style={styles.muted}>No birds yet. A survey with zero birds still counts.</Text> : null}
        {isDraft ? <Button title="Add a bird" onPress={addBird} /> : null}
      </Card>

      <Text style={styles.h1}>Beach conditions</Text>
      <DynamicForm fields={surveyFields} data={form} onChange={setField} disabled={!isDraft} />

      {showProblems && problems.length ? (
        <Banner kind="error">
          <Text style={{ color: colors.danger, fontWeight: '700' }}>Before submitting:</Text>
          {problems.map((p, i) => (
            <Text key={i} style={{ color: colors.danger }}>
              • {p.where}: {p.message}
            </Text>
          ))}
        </Banner>
      ) : null}

      {isDraft ? <Button title="Submit survey" onPress={submit} busy={busy} /> : null}
      {editable && !isDraft ? <Button title="Edit survey" kind="secondary" onPress={reopen} /> : null}
      {editable ? <Button title="Delete survey" kind="danger" onPress={remove} /> : null}

      <BeachPicker
        visible={pickBeach}
        beaches={beaches}
        position={null}
        onClose={() => setPickBeach(false)}
        onPick={(b) => {
          updateSurvey(survey.id, { beach_id: b.id });
          setPickBeach(false);
        }}
      />
    </Screen>
  );
}
