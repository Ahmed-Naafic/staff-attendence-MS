/*
 * 2. Sign in with phone number and password (POST /api/auth/login, client 'mobile'). "Forgot
 * password?" explains the approved recovery: the branch Manager sets a new temporary password.
 */
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { userMessage } from '../../api/errors';
import { useSession } from '../../auth/SessionProvider';
import { AppText, Button, ConfirmDialog, Icon, Logo, Notice, Screen, TextField } from '../../components/ui';
import { useTheme } from '../../theme/ThemeProvider';
import { space } from '../../theme/tokens';

import { t } from '../../i18n/index.js';
export default function SignInScreen() {
  const { colors } = useTheme();
  const { signIn, notice, configured } = useSession();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState(null);
  const [busy, setBusy] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  // A teacher of several schools (same phone): the schools to choose from after a correct password.
  const [schools, setSchools] = useState(null);
  const passwordInput = useRef(null);

  async function signInTo(schoolId) {
    setBusy(schoolId ?? true);
    try {
      await signIn({ phone: phone.trim(), password, schoolId });
    } catch (error) {
      setBusy(false);
      if (error?.code === 'CHOOSE_SCHOOL' && Array.isArray(error.details?.schools)) {
        setSchools(error.details.schools);
        return;
      }
      setSchools(null);
      setFailure(userMessage(error));
    }
  }

  function submit() {
    if (busy) return;
    const problems = {};
    if (!phone.trim()) problems.phone = t('Enter your phone number or email.');
    if (!password) problems.password = t('Enter your password.');
    setErrors(problems);
    setFailure(null);
    if (Object.keys(problems).length) return;
    signInTo();
  }

  if (schools) {
    return (
      <Screen edges={['top', 'bottom']} style={{ backgroundColor: colors.surface }}>
        <ScrollView contentContainerStyle={styles.content}>
          <AppText variant="title" color={colors.fg}>
            {t('Choose your school')}
          </AppText>
          <AppText variant="body" color={colors.fgSecondary} style={{ marginTop: space(1), marginBottom: space(4) }}>
            {t('You work in more than one school. Choose the school to sign in to.')}
          </AppText>
          {failure ? (
            <View style={{ marginBottom: space(4) }}>
              <Notice tone="error" message={failure} />
            </View>
          ) : null}
          {schools.map((school) => (
            <Button key={school.id} testID={`school-${school.id}`} title={school.name} variant="secondary" onPress={() => signInTo(school.id)} loading={busy === school.id} disabled={Boolean(busy)} style={{ marginBottom: space(2) }} />
          ))}
          <Button
            title={t('Back')}
            variant="ghost"
            disabled={Boolean(busy)}
            onPress={() => {
              setSchools(null);
              setPassword('');
            }}
            style={{ marginTop: space(2) }}
          />
        </ScrollView>
      </Screen>
    );
  }

  return (
    <Screen edges={['top', 'bottom']} style={{ backgroundColor: colors.surface }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.brand}>
            <Logo size={72} />
            <AppText variant="display" color={colors.fg} style={{ marginTop: space(3), fontSize: 32 }}>
             {t('Kormeer platform')}
            </AppText>
            <AppText variant="body" color={colors.fgSecondary}>
             {t('Staff Attendance')}
            </AppText>
          </View>

          {!configured ? <Notice tone="error" title={t('Server not set')} message={t('The app has no server address. Set EXPO_PUBLIC_API_URL and restart it.')} /> : null}
          {notice ? (
            <View style={{ marginBottom: space(4) }}>
              <Notice tone="info" message={notice} />
            </View>
          ) : null}
          {failure ? (
            <View style={{ marginBottom: space(4) }}>
              <Notice tone="error" message={failure} />
            </View>
          ) : null}

          <TextField
            testID="phone"
            label={t('Phone number or email')}
            icon="person-outline"
            value={phone}
            onChangeText={setPhone}
            placeholder={t('Staff: phone number · Managers: email')}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="username"
            autoComplete="username"
            returnKeyType="next"
            onSubmitEditing={() => passwordInput.current?.focus()}
            error={errors.phone}
          />
          <TextField
            testID="password"
            ref={passwordInput}
            label={t('Password')}
            icon="lock-closed-outline"
            value={password}
            onChangeText={setPassword}
            secure
            textContentType="password"
            autoComplete="password"
            returnKeyType="go"
            onSubmitEditing={submit}
            error={errors.password}
          />
          <Button testID="sign-in" title={t('Sign in')} onPress={submit} loading={busy === true} disabled={!configured} style={{ marginTop: space(2) }} />
          <Pressable accessibilityRole="button" onPress={() => setForgotOpen(true)} style={styles.forgot} hitSlop={8}>
            <AppText variant="label" color={colors.interactive} style={{ fontWeight: '600' }}>
             {t('Forgot password?')}
            </AppText>
          </Pressable>

          <View style={styles.illustration} importantForAccessibility="no-hide-descendants">
            <Icon name="school-outline" size={120} color={colors.interactiveSoft} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
      <ConfirmDialog
        visible={forgotOpen}
        title={t('Forgot your password?')}
        message={t('Ask your branch Manager to set a new temporary password for you. Then sign in with it and choose a new password.')}
        confirmLabel={t('OK')}
        cancelLabel={null}
        onConfirm={() => setForgotOpen(false)}
        onCancel={() => setForgotOpen(false)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, padding: space(6), justifyContent: 'center' },
  brand: { alignItems: 'center', marginBottom: space(8) },
  forgot: { alignSelf: 'center', marginTop: space(4), minHeight: 40, justifyContent: 'center' },
  illustration: { alignItems: 'center', marginTop: space(8) },
});
