/**
 * Settings -- where the server is and the token to reach it.
 *
 * A phone cannot assume `localhost`, so this screen exists on every platform.
 * It also reports whether the server requires a token, which is the fastest
 * way to diagnose a 401.
 */
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Field } from '../src/components/Field';
import { Body, Button, Caveat, Chip, Divider, Panel, Row, Screen, Small } from '../src/components/ui';
import { useQuery, useSession } from '../src/hooks';
import { defaultBaseUrl, tokenStorageNote } from '../src/settings';
import { spacing, type } from '../src/theme';

export default function SettingsScreen() {
  const session = useSession();
  const { settings, update, health, healthError, recheck, ready, demo } = session;
  const [baseUrl, setBaseUrl] = useState(settings.baseUrl);
  const [token, setToken] = useState(settings.token ?? '');
  const [saved, setSaved] = useState(false);
  // A store build is pointed at the hosted server, so the server fields are
  // developer tools there: tucked behind "Advanced" instead of up front.
  const storeBuild = !!process.env.EXPO_PUBLIC_CAREEROS_API_URL;
  const [advanced, setAdvanced] = useState(false);

  useEffect(() => {
    if (ready) {
      setBaseUrl(settings.baseUrl);
      setToken(settings.token ?? '');
    }
  }, [ready, settings.baseUrl, settings.token]);

  const save = async () => {
    await update({ baseUrl: baseUrl.trim().replace(/\/+$/, ''), token: token.trim() || null });
    setSaved(true);
    recheck();
    setTimeout(() => setSaved(false), 2500);
  };

  if (demo) {
    return (
      <Screen>
        <Panel title="Demo build">
          <Body>This build has no server to configure.</Body>
          <Small style={{ marginTop: spacing.sm }}>
            Every score, verdict, ATS keyword and factuality result you can see was produced by
            the real engines against the sample profile and job set, then frozen into the bundle.
          </Small>
          <Small style={{ marginTop: spacing.sm }}>
            What is not live: natural-language search answers only the recorded queries, the agent
            replays a transcript instead of reasoning, and status changes are lost on reload.
          </Small>
          <Caveat>
            Run it for real with: careeros serve — then this screen takes a server address and an
            API token.
          </Caveat>
        </Panel>
      </Screen>
    );
  }

  return (
    <Screen>
      <AccountPanel />

      <Panel title="Privacy">
        <Small>What it stores, who processes it, and how to delete everything.</Small>
        <Row style={{ marginTop: spacing.md }} gap={spacing.sm}>
          <Button
            label="Read the privacy policy"
            small
            onPress={() => WebBrowser.openBrowserAsync(`${settings.baseUrl}/privacy`)}
          />
          {storeBuild ? (
            <Button label={advanced ? 'Hide advanced' : 'Advanced'} small onPress={() => setAdvanced(!advanced)} />
          ) : null}
        </Row>
      </Panel>

      {storeBuild && !advanced ? null : (
      <>
      <Panel title="Server">
        <Field
          label="API base URL"
          value={baseUrl}
          onChangeText={setBaseUrl}
          placeholder="http://192.168.1.20:8000"
          keyboardType="url"
          hint={`Default for this device: ${defaultBaseUrl()}`}
        />
        <View style={{ marginTop: spacing.md }}>
          <Field
            label="API token"
            value={token}
            onChangeText={setToken}
            placeholder="only if CAREEROS_API_TOKEN is set on the server"
            secure
            hint={tokenStorageNote}
          />
        </View>
        <Row style={{ marginTop: spacing.md }} gap={spacing.sm}>
          <Button label="Save" variant="primary" small onPress={save} />
          <Button label="Test connection" small onPress={recheck} />
          {saved ? <Chip label="Saved" tone="ok" /> : null}
        </Row>
      </Panel>

      <Panel title="Connection">
        {health ? (
          <>
            <Row gap={spacing.sm}>
              <Chip label="connected" tone="ok" />
              <Chip label={`auth ${health.auth_required ? 'required' : 'open'}`} tone={health.auth_required ? 'warn' : 'neutral'} />
              <Chip label={`db: ${health.database}`} />
            </Row>
            <Small style={{ marginTop: spacing.sm }}>
              {`Countries: ${health.countries.join(', ')} · ${health.seed_domains} seed domains · ${health.skill_nodes} skills`}
            </Small>
            <Small>
              {`AI layer: ${health.llm_available ? health.llm_provider : 'heuristics only'}`}
            </Small>
            {!health.llm_available ? (
              <Caveat>
                The Agent tab needs model access on the server (ANTHROPIC_API_KEY). Everything
                else — ranking, matching, ATS, resumes — works without it.
              </Caveat>
            ) : null}
          </>
        ) : (
          <>
            <Row gap={spacing.sm}>
              <Chip label="not connected" tone="bad" />
            </Row>
            {healthError ? <Small style={{ marginTop: spacing.sm }}>{healthError}</Small> : null}
            <Divider />
            <Body style={{ ...type.small }}>To connect from a phone:</Body>
            <Small style={{ marginTop: spacing.xs }}>
              {'1. Start the server so it listens on your network:\n   careeros serve --host 0.0.0.0'}
            </Small>
            <Small style={{ marginTop: spacing.xs }}>
              {'2. Set a token first — the API is otherwise open to your LAN:\n   export CAREEROS_API_TOKEN=$(openssl rand -hex 24)'}
            </Small>
            <Small style={{ marginTop: spacing.xs }}>
              {'3. Put your computer’s LAN address above, e.g. http://192.168.1.20:8000'}
            </Small>
          </>
        )}
      </Panel>
      </>
      )}
    </Screen>
  );
}


/**
 * Who you are signed in as.
 *
 * Kept on the Settings screen rather than behind a tab because it is only
 * looked at twice -- once to sign in, once to check which account the data
 * belongs to.
 */
function AccountPanel() {
  const session = useSession();
  const info = useQuery(() => session.client.session(), [session.settings.token]);
  const signedIn = info.data?.signed_in === true ? info.data : null;

  return (
    <Panel title="Account">
      {signedIn ? (
        <>
          <Body style={{ fontWeight: '600' }}>{signedIn.user.full_name}</Body>
          <Small>{signedIn.user.email}</Small>
          <Row gap={spacing.sm} style={{ marginTop: spacing.sm }}>
            <Chip label={`signed in via ${signedIn.method}`} tone="ok" />
            <Chip label={`${Math.round(signedIn.expires_in_seconds / 86400)} days left`} />
            {signedIn.user.has_profile ? null : <Chip label="no profile yet" tone="warn" />}
          </Row>
          {signedIn.user.has_profile ? null : (
            <Caveat>
              Jobs will be classified and ranked by deadline, but match scores and
              work-authorization verdicts need your profile and evidence first.
            </Caveat>
          )}
          <Row style={{ marginTop: spacing.md }} gap={spacing.sm}>
            <Button
              label="Sign out"
              variant="danger"
              small
              onPress={async () => {
                await session.update({ ...session.settings, token: null });
                session.recheck();
                info.refresh();
              }}
            />
            <Button label="Switch account" small onPress={() => router.push('/signin')} />
          </Row>
          <DeleteAccount email={signedIn.user.email} onDeleted={async () => {
            await session.update({ ...session.settings, token: null });
            session.recheck();
            info.refresh();
          }} />
        </>
      ) : (
        <>
          <Body muted>
            Not signed in. Sign in with Google or an emailed code to get your own account —
            your evidence, résumés and applications stay yours.
          </Body>
          <Caveat>No passwords: the server has nowhere to store one.</Caveat>
          <Row style={{ marginTop: spacing.md }}>
            <Button label="Sign in" variant="primary" small onPress={() => router.push('/signin')} />
          </Row>
        </>
      )}
    </Panel>
  );
}


/** Permanent, so it asks for the address to be typed rather than a second tap. */
function DeleteAccount({ email, onDeleted }: { email: string; onDeleted: () => Promise<void> }) {
  const { client } = useSession();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <View style={{ marginTop: spacing.lg }}>
        <Divider />
        <Button label="Delete my account" variant="danger" small onPress={() => setOpen(true)} />
      </View>
    );
  }
  return (
    <View style={{ marginTop: spacing.lg }}>
      <Divider />
      <Body style={{ fontWeight: '600' }}>Delete your account and all its data</Body>
      <Small style={{ marginTop: 2 }}>
        Your profile, résumés, evidence, applications and history are removed for good.
        Applications already sent to employers stay with them.
      </Small>
      <View style={{ marginTop: spacing.sm }}>
        <Field label={`Type ${email} to confirm`} value={typed} onChangeText={setTyped} placeholder={email} />
      </View>
      {error ? <Small style={{ marginTop: spacing.xs }}>{error}</Small> : null}
      <Row gap={spacing.sm} style={{ marginTop: spacing.sm }}>
        <Button
          label="Delete for good"
          variant="danger"
          small
          pending={pending}
          disabled={typed.trim().toLowerCase() !== email.toLowerCase()}
          onPress={async () => {
            setPending(true);
            setError(null);
            try {
              await client.deleteAccount(typed);
              await onDeleted();
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setPending(false);
            }
          }}
        />
        <Button label="Cancel" small onPress={() => setOpen(false)} />
      </Row>
    </View>
  );
}
