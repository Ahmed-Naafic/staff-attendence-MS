/*
 * My devices (docs/mobile/devices.md): the phones registered to this account (at most three), with
 * "Report lost or stolen" for another of them: it is blocked at once and wiped when it next connects.
 * Waiting requests for another phone are shown with their state. Online only.
 */
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { userMessage } from '../../api/errors';
import { useSession } from '../../auth/SessionProvider';
import { AppText, Badge, Button, Card, ConfirmDialog, LoadingView, Notice, Screen, ScreenHeader } from '../../components/ui';
import { formatDayTime } from '../../lib/format';
import { useTheme } from '../../theme/ThemeProvider';
import { space } from '../../theme/tokens';

import { t } from '../../i18n/index.js';
export const DEVICE_STATUS = {
  active: ['Active', 'success'],
  revoked: ['Revoked', 'warning'],
  lost: [t('Lost or stolen'), 'error'],
};
export const WIPE_LABEL = { requested: t('Wipe requested'), delivered: t('Wipe delivered'), completed: t('Wiped') };

/** One phone: name, model, state, dates and wipe progress. */
export function DeviceCard({ device, owner, children }) {
  const { colors } = useTheme();
  const [label, tone] = DEVICE_STATUS[device.status] ?? [device.status, 'neutral'];
  return (
    <Card style={{ gap: space(1) }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space(2) }}>
        <AppText variant="cardTitle" style={{ flex: 1 }} numberOfLines={1}>
          {owner ? `${owner} · ${device.name}` : device.name}
        </AppText>
        <Badge label={device.current ? t('This phone') : label} tone={device.current ? 'info' : tone} />
      </View>
      <AppText variant="small" color={colors.fgSecondary}>{[device.platform, device.model, device.appVersion && `app ${device.appVersion}`].filter(Boolean).join(' · ')}</AppText>
      <AppText variant="caption" color={colors.fgMuted}>{t('Registered {formatDayTime} · last active {formatDayTime2}', { formatDayTime: formatDayTime(device.registeredAt, 'UTC'), formatDayTime2: formatDayTime(device.lastSeenAt, 'UTC') })}</AppText>
      {device.revokedAt ? <AppText variant="caption" color={colors.fgMuted}>{`${label} ${formatDayTime(device.revokedAt, 'UTC')}${device.revokedBy ? ` by ${device.revokedBy}` : ''}${device.revokeReason ? `: ${device.revokeReason}` : ''}`}</AppText> : null}
      {device.wipe ? <AppText variant="small" color={colors.errorFg}>{WIPE_LABEL[device.wipe.state] ?? device.wipe.state}</AppText> : null}
      {children}
    </Card>
  );
}

export default function DevicesScreen({ navigation }) {
  const { api } = useSession();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [message, setMessage] = useState(null);

  const load = useCallback(async () => {
    try {
      setData((await api.request('/api/devices/mine')).data);
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, [api]);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function reportLost(device) {
    setConfirm(null);
    try {
      await api.request(`/api/devices/${device.id}/report-lost`, { method: 'POST', body: {} });
      setMessage({ tone: 'success', text: t('{name} is blocked. Its Kormeer platform data is deleted when it next connects. Your Manager and School Owner were told.', { name: device.name }) });
      await load();
    } catch (e) {
      setMessage({ tone: 'error', text: userMessage(e) });
    }
  }

  const current = data?.devices.find((d) => d.current);
  return (
    <Screen>
      <ScreenHeader title={t('My devices')} subtitle={data ? t('At most {max} phones', { max: data.max }) : undefined} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={{ padding: space(5), paddingTop: 0, gap: space(3) }} refreshControl={<RefreshControl refreshing={false} onRefresh={load} />}>
        {!data && !error ? <LoadingView /> : null}
        {error ? <Notice title={t('Your devices could not be loaded')} message={userMessage(error)} onRetry={load} /> : null}
        {message ? <Notice tone={message.tone} message={message.text} /> : null}
        {data && !current ? <Notice tone="info" message={t('This phone signed in before phones were registered. Sign out and in again to register it.')} /> : null}
        {(data?.devices ?? []).map((d) => (
          <DeviceCard key={d.id} device={d}>
            {d.status === 'active' && !d.current && current ? <Button testID={`report-lost-${d.id}`} title={t('Report lost or stolen')} variant="ghost" icon="alert-circle-outline" onPress={() => setConfirm(d)} style={{ alignSelf: 'flex-start', paddingHorizontal: 0, minHeight: 40 }} /> : null}
          </DeviceCard>
        ))}
        {(data?.requests ?? []).map((r) => (
          <Card key={r.id}>
            <AppText variant="cardTitle">{t('Request: {name}', { name: r.name })}</AppText>
            <AppText variant="small">{r.status === 'pending' ? t('Waiting for your Manager or School Owner') : r.status === 'approved' ? t('Approved: sign in on that phone') : t('Refused')}</AppText>
          </Card>
        ))}
      </ScrollView>
      <ConfirmDialog
        visible={Boolean(confirm)}
        title={t('Report {v1} lost or stolen?', { v1: confirm?.name ?? '' })}
        message={t('It is signed out and blocked now, and everything Kormeer platform keeps on it (including records not uploaded) is deleted when it next connects. This cannot be undone; if you find it, sign in again to register it as a new phone.')}
        confirmLabel={t('Report and wipe')}
        destructive
        onConfirm={() => reportLost(confirm)}
        onCancel={() => setConfirm(null)}
      />
    </Screen>
  );
}
