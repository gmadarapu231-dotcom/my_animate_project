/**
 * First-run setup, on the phone: résumé, where you can work, confirm the facts.
 *
 * Each step saves as soon as it is done, so leaving halfway loses nothing and
 * the Autopilot screen can say exactly what is left. Nothing parsed from the
 * résumé is usable until the person ticks it here -- that is the one step the
 * product will never do on their behalf.
 */
import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { CountryStatuses, EvidenceFact, OnboardingStatus } from '../src/api';
import {
  Body,
  Button,
  Caveat,
  ErrorNote,
  FilterChip,
  PageHeader,
  Panel,
  Row,
  Screen,
  Small,
  StepLabel,
} from '../src/components/ui';
import { useQuery, useSession } from '../src/hooks';
import { radius, spacing, type, usePalette } from '../src/theme';

/** Read a picked file as base64 without a filesystem module: works on web and native. */
async function toBase64(uri: string): Promise<string> {
  const blob = await (await fetch(uri)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1] ?? '');
    reader.readAsDataURL(blob);
  });
}

export default function OnboardingScreen() {
  const { client } = useSession();
  const p = usePalette();
  const state = useQuery(() => client.onboarding(), []);
  const packs = useQuery(() => client.onboardingCountries(), []);
  const [status, setStatus] = useState<OnboardingStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pasted, setPasted] = useState('');
  const [showPaste, setShowPaste] = useState(false);
  const [country, setCountry] = useState<string>('US');
  const [facts, setFacts] = useState<EvidenceFact[]>([]);
  const [ticked, setTicked] = useState<Set<number>>(new Set());

  const current = status ?? state.data ?? null;
  const done = (key: string) => !!current?.steps.find((s) => s.key === key)?.done;

  const loadFacts = async () => {
    try {
      const result = await client.evidenceFacts();
      setFacts(result.items);
      setTicked(new Set(result.items.filter((f) => f.verified).map((f) => f.id)));
    } catch {
      setFacts([]);
    }
  };

  useEffect(() => {
    if (done('resume')) loadFacts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.evidence]);

  const run = async (key: string, action: () => Promise<OnboardingStatus | undefined>) => {
    setBusy(key);
    setError(null);
    try {
      const next = await action();
      if (next) setStatus(next);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const pickResume = () =>
    run('resume', async () => {
      const picked = await DocumentPicker.getDocumentAsync({
        type: [
          'application/pdf',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'text/plain',
          'text/markdown',
        ],
        copyToCacheDirectory: true,
      });
      if (picked.canceled || !picked.assets?.length) return undefined;
      const file = picked.assets[0];
      const content = await toBase64(file.uri);
      return (await client.uploadResume({ filename: file.name, content_base64: content })).status;
    });

  const sendPasted = () =>
    run('resume', async () => (await client.uploadResume({ text: pasted })).status);

  const pickStatus = (code: string, statusId: string) =>
    run('auth', async () => (await client.setWorkAuthorization(code, statusId)).status);

  const confirm = () =>
    run('verify', async () => (await client.verifyFacts(Array.from(ticked))).status);

  const pack: CountryStatuses | undefined = packs.data?.countries.find((c) => c.country === country);
  const chosen = current?.work_authorization.find((a) => a.country === country)?.status_id;

  return (
    <Screen>
      <PageHeader
        label="setup"
        title="Let's get you set up."
        subtitle="Three short steps. Each one saves as you go, so you can stop and come back."
      />
      {state.error ? <ErrorNote message={state.error.message} onRetry={state.refresh} /> : null}
      {error ? <ErrorNote message={error} /> : null}

      {/* -- 1. résumé ------------------------------------------------------- */}
      <Panel>
        <StepLabel index={1} label="résumé" live={done('resume')} />
        <Body style={{ ...type.h2, marginTop: spacing.sm }}>Add your résumé</Body>
        <Small style={{ marginTop: spacing.xs }}>
          PDF, Word (.docx) or text. Your job titles become the searches, and every line it reads
          waits for you to confirm it.
        </Small>
        {done('resume') ? (
          <Small style={{ marginTop: spacing.sm, color: p.signal }}>
            {`Read ${current?.evidence ?? 0} facts. Searching as ${current?.tracks.map((t) => t.name).join(', ') || '…'}.`}
          </Small>
        ) : null}
        <Row gap={spacing.sm} style={{ marginTop: spacing.md }}>
          <Button
            label={done('resume') ? 'Upload a newer one' : 'Choose a file'}
            variant={done('resume') ? 'default' : 'primary'}
            onPress={pickResume}
            pending={busy === 'resume'}
          />
          <Button label={showPaste ? 'Hide' : 'Paste text instead'} onPress={() => setShowPaste(!showPaste)} />
        </Row>
        {showPaste ? (
          <View style={{ marginTop: spacing.md }}>
            <TextInput
              value={pasted}
              onChangeText={setPasted}
              multiline
              placeholder="Paste your résumé here"
              placeholderTextColor={p.muted}
              style={{
                minHeight: 160,
                borderWidth: 1,
                borderColor: p.line,
                borderRadius: radius.md,
                padding: spacing.md,
                color: p.ink,
                backgroundColor: p.panelAlt,
                textAlignVertical: 'top',
              }}
            />
            <View style={{ marginTop: spacing.sm, alignSelf: 'flex-start' }}>
              <Button
                label="Read it"
                variant="primary"
                small
                onPress={sendPasted}
                disabled={pasted.trim().length < 80}
                pending={busy === 'resume'}
              />
            </View>
          </View>
        ) : null}
      </Panel>

      {/* -- 2. work authorization ----------------------------------------- */}
      <Panel>
        <StepLabel index={2} label="where you can work" live={done('work_authorization')} />
        <Body style={{ ...type.h2, marginTop: spacing.sm }}>Where can you work?</Body>
        <Small style={{ marginTop: spacing.xs }}>
          This decides which postings it applies to. It is never guessed from your résumé.
        </Small>
        <Row gap={spacing.sm} style={{ marginTop: spacing.md }}>
          {(packs.data?.countries ?? []).map((c) => (
            <FilterChip
              key={c.country}
              label={c.name}
              active={country === c.country}
              onPress={() => setCountry(c.country)}
            />
          ))}
        </Row>
        <View style={{ marginTop: spacing.md, gap: spacing.xs }}>
          {(pack?.statuses ?? [])
            .filter((s) => s.id !== 'unknown')
            .map((s) => {
              const active = chosen === s.id;
              return (
                <Pressable
                  key={s.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                  onPress={() => pickStatus(country, s.id)}
                  disabled={busy === 'auth'}
                  style={{
                    borderWidth: active ? 2 : 1,
                    borderColor: active ? p.ink : p.line,
                    borderRadius: radius.md,
                    paddingVertical: spacing.sm + 2,
                    paddingHorizontal: spacing.md,
                    backgroundColor: p.panel,
                  }}
                >
                  <Text style={{ color: p.ink, fontWeight: active ? '700' : '500' }}>{s.label}</Text>
                  {s.needs_sponsorship_now ? <Small>needs sponsorship</Small> : null}
                </Pressable>
              );
            })}
        </View>
      </Panel>

      {/* -- 3. confirm ---------------------------------------------------- */}
      <Panel>
        <StepLabel index={3} label="confirm" live={done('verify')} />
        <Body style={{ ...type.h2, marginTop: spacing.sm }}>Confirm what's true</Body>
        <Small style={{ marginTop: spacing.xs }}>
          Only what you tick can appear on a résumé it sends. Untick anything it got wrong.
        </Small>
        {!done('resume') ? (
          <Small style={{ marginTop: spacing.md }}>Add your résumé first.</Small>
        ) : (
          <View style={{ marginTop: spacing.md }}>
            <Row gap={spacing.sm} style={{ marginBottom: spacing.sm }}>
              <Button label="Tick all" small onPress={() => setTicked(new Set(facts.map((f) => f.id)))} />
              <Button label="Clear" small onPress={() => setTicked(new Set())} />
            </Row>
            {facts.map((fact) => {
              const on = ticked.has(fact.id);
              return (
                <Pressable
                  key={fact.id}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  onPress={() => {
                    const next = new Set(ticked);
                    if (on) next.delete(fact.id);
                    else next.add(fact.id);
                    setTicked(next);
                  }}
                  style={{
                    flexDirection: 'row',
                    gap: spacing.sm,
                    paddingVertical: spacing.sm,
                    borderTopWidth: 1,
                    borderTopColor: p.line,
                  }}
                >
                  <View
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 6,
                      borderWidth: 1.5,
                      borderColor: on ? p.signal : p.muted,
                      backgroundColor: on ? p.signal : 'transparent',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginTop: 1,
                    }}
                  >
                    {on ? <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>✓</Text> : null}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Body>{fact.text}</Body>
                    {fact.role_title ? <Small>{fact.role_title}</Small> : null}
                  </View>
                </Pressable>
              );
            })}
            <View style={{ marginTop: spacing.md, alignSelf: 'flex-start' }}>
              <Button
                label={`Confirm ${ticked.size} fact${ticked.size === 1 ? '' : 's'}`}
                variant="primary"
                onPress={confirm}
                disabled={ticked.size === 0}
                pending={busy === 'verify'}
              />
            </View>
          </View>
        )}
      </Panel>

      {current?.complete ? (
        <Panel accent={p.signal}>
          <Body style={{ fontWeight: '600' }}>You're set up.</Body>
          <Small style={{ marginTop: 2 }}>
            Turn on the autopilot and it starts with a dry run, so you see what it would send first.
          </Small>
          <View style={{ marginTop: spacing.md, alignSelf: 'flex-start' }}>
            <Button label="Go to Autopilot" variant="primary" onPress={() => router.replace('/autopilot')} />
          </View>
        </Panel>
      ) : (
        <Caveat>You can finish this later from the Autopilot tab.</Caveat>
      )}
    </Screen>
  );
}
