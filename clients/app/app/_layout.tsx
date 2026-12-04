import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View, useColorScheme } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { DemoBanner } from '../src/components/DemoBanner';
import { SessionContext, useSessionState } from '../src/hooks';
import { usePalette } from '../src/theme';

export { ErrorBoundary } from 'expo-router';

export const unstable_settings = { initialRouteName: '(tabs)' };

export default function RootLayout() {
  const scheme = useColorScheme();
  const session = useSessionState();
  const p = usePalette();

  return (
    <SafeAreaProvider>
      <SessionContext.Provider value={session}>
        <ThemeProvider value={scheme === 'dark' ? DarkTheme : DefaultTheme}>
          <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
          {session.demo ? <DemoBanner /> : null}
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: p.panel },
              headerTitleStyle: { color: p.ink, fontSize: 16 },
              headerTintColor: p.accent,
              contentStyle: { backgroundColor: p.bg },
            }}
          >
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="job" options={{ title: 'Job' }} />
            <Stack.Screen name="settings" options={{ title: 'Settings', presentation: 'modal' }} />
            <Stack.Screen name="signin" options={{ title: 'Sign in', presentation: 'modal' }} />
            <Stack.Screen name="onboarding" options={{ title: 'Set up' }} />
          </Stack>
        </ThemeProvider>
      </SessionContext.Provider>
    </SafeAreaProvider>
  );
}
