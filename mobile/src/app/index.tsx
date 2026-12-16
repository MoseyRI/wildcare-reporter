import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { Banner, Button, Card, Screen, colors, styles } from '../components/ui';
import { useAuth } from '../lib/auth';
import { formatDate, formatTime } from '../lib/dates';
import { mergeHistory, reviewLabel, type ServerSurvey } from '../lib/history';
import { useLocalQuery } from '../lib/hooks';
import { loadMyBeaches } from '../lib/myBeaches';
import { getCachedServerSurveys } from '../lib/refData';
import { getBeach, listSurveys, outboxCounts } from '../lib/repo';
import { syncNow } from '../lib/sync';
import type { LocalSurvey, OutboxStatus } from '../lib/types';

const STATUS: Record<OutboxStatus, string> = {
  draft: 'In progress',
  waiting: 'Saved, will upload',
  uploading: 'Uploading…',
  uploaded: 'Uploaded',
  failed: 'Upload failed, will retry',
};

export default function Home() {
  const { ready, session, profile, refreshError, refresh, signOut } = useAuth();
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const { data: counts } = useLocalQuery(outboxCounts);
  const { data: myBeaches = [] } = useLocalQuery(loadMyBeaches);
  const { data: surveys = [] } = useLocalQuery(async () => {
    const list = await listSurveys();
    return Promise.all(list.map(async (s) => ({ s, beach: (await getBeach(s.beach_id))?.name ?? 'Beach not picked' })));
  });
  // Uploaded surveys kept on the server, so the history survives signing out or a new phone.
  const { data: sent = [] } = useLocalQuery(async () => {
    const list = await getCachedServerSurveys();
    return Promise.all(list.map(async (r) => ({ r, beach: (await getBeach(r.beach_id))?.name ?? 'Beach' })));
  });

  if (!ready) return null;
  if (!session) return <Redirect href="/sign-in" />;

  const pending = (counts?.waiting ?? 0) + (counts?.failed ?? 0);

  const sync = async () => {
    setSyncing(true);
    setSyncMsg(null);
    await refresh();
    const r = await syncNow(true);
    setSyncing(false);
    setSyncMsg(r.skipped ?? (r.failed ? `${r.uploaded} uploaded, ${r.failed} still waiting.` : r.uploaded ? `${r.uploaded} uploaded.` : 'Nothing waiting.'));
  };

  const confirmSignOut = () => {
    const unsynced = pending + (counts?.drafts ?? 0);
    Alert.alert(
      'Sign out?',
      unsynced
        ? `${unsynced} report${unsynced === 1 ? ' has' : 's have'} not uploaded. Signing out deletes ${unsynced === 1 ? 'it' : 'them'} from this phone for good.`
        : 'Your uploaded reports stay safe with Wildcare.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: unsynced ? 'Delete and sign out' : 'Sign out', style: 'destructive', onPress: signOut },
      ],
    );
  };

  const inProgress = surveys.filter(({ s }) => s.status === 'draft');
  const rest = surveys.filter(({ s }) => s.status !== 'draft');
  const beachOf = new Map([...surveys.map(({ s, beach }) => [s.id, beach] as const), ...sent.map(({ r, beach }) => [r.id, beach] as const)]);
  const history = mergeHistory(
    rest.map(({ s }) => s),
    sent.map(({ r }) => r),
  );

  return (
    <Screen>
      <Text style={styles.h1}>Hi {profile?.full_name?.split(' ')[0] ?? 'there'}</Text>
      {refreshError ? <Banner kind="error">{refreshError}</Banner> : null}

      <Button title="Start a survey" onPress={() => router.push('/survey/new')} />

      {myBeaches.length ? null : (
        <Card title="Choose your beach">
          <Text style={styles.body}>Pick a beach near you that you can walk about once a month. Beaches that still need walkers are shown first.</Text>
          <Button title="Choose your beach" kind="secondary" onPress={() => router.push('/beaches')} />
        </Card>
      )}

      {myBeaches.length ? (
        <Card title="Your beaches">
          {myBeaches.map(({ beach, status, label, adopters }) => (
            <Pressable
              key={beach.id}
              accessibilityRole="button"
              accessibilityHint="Starts a survey of this beach"
              onPress={() => router.push({ pathname: '/survey/new', params: { beachId: beach.id } })}
              style={({ pressed }) => [{ paddingVertical: 10, borderTopWidth: 1, borderColor: colors.line }, pressed && { opacity: 0.6 }]}
            >
              <Text style={styles.body}>{beach.name}</Text>
              <Text
                style={{
                  color: status.state === 'overdue' ? colors.danger : status.state === 'ok' ? colors.muted : colors.warnInk,
                  fontWeight: status.state === 'ok' ? '400' : '700',
                }}
              >
                {label}
                {status.lastWalked ? ` · last walked ${formatDate(status.lastWalked)}` : ''}
              </Text>
              {adopters > 1 ? <Text style={styles.muted}>Shared with {adopters - 1} other volunteer{adopters === 2 ? '' : 's'}</Text> : null}
            </Pressable>
          ))}
          <Button title="Change your beaches" kind="secondary" onPress={() => router.push('/beaches')} />
        </Card>
      ) : null}

      <Card title="Upload">
        <Text style={styles.body}>
          {pending ? `${pending} report${pending === 1 ? '' : 's'} waiting to upload` : 'Everything is uploaded.'}
        </Text>
        {syncMsg ? <Text style={styles.muted}>{syncMsg}</Text> : null}
        <Button title="Sync now" kind="secondary" onPress={sync} busy={syncing} />
      </Card>

      {inProgress.length ? (
        <Card title="In progress">
          {inProgress.map(({ s, beach }) => (
            <SurveyRow key={s.id} s={s} beach={beach} />
          ))}
        </Card>
      ) : null}

      <Card title="Your surveys">
        {history.length ? (
          history.map((h) =>
            h.kind === 'local' ? (
              <SurveyRow key={h.local.id} s={h.local} beach={beachOf.get(h.local.id) ?? 'Beach'} />
            ) : (
              <SentRow key={h.server.id} r={h.server} beach={beachOf.get(h.server.id) ?? 'Beach'} />
            ),
          )
        ) : (
          <Text style={styles.muted}>Surveys you submit appear here.</Text>
        )}
      </Card>

      <View style={{ marginTop: 20 }}>
        <Text style={styles.muted}>Signed in as {profile?.email ?? session.user.email}</Text>
        <Button title="Sign out" kind="danger" onPress={confirmSignOut} />
      </View>
    </Screen>
  );
}

// An uploaded survey that isn't stored on this phone (for example after
// signing out). Its details stay with Wildcare, so the row isn't tappable.
function SentRow({ r, beach }: { r: ServerSurvey; beach: string }) {
  return (
    <View style={{ paddingVertical: 10, borderTopWidth: 1, borderColor: colors.line }} accessible>
      <Text style={styles.body}>
        {beach} · {formatDate(r.survey_date)} {formatTime(r.started_at)}
      </Text>
      <Text style={styles.muted}>
        {reviewLabel(r.review_status)} · {r.bird_count} bird{r.bird_count === 1 ? '' : 's'}
        {r.survey_kind === 'incidental' ? ' · incidental' : ''}
      </Text>
    </View>
  );
}

function SurveyRow({ s, beach }: { s: LocalSurvey; beach: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(`/survey/${s.id}`)}
      style={({ pressed }) => [{ paddingVertical: 10, borderTopWidth: 1, borderColor: colors.line }, pressed && { opacity: 0.6 }]}
    >
      <Text style={styles.body}>
        {beach} · {formatDate(s.survey_date)} {formatTime(s.started_at)}
      </Text>
      <Text style={[styles.muted, s.status === 'failed' && { color: colors.danger }]}>
        {STATUS[s.status]}
        {s.status === 'failed' && s.last_error ? `: ${s.last_error}` : ''}
      </Text>
    </Pressable>
  );
}
