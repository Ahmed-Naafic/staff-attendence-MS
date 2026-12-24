/* One notification or announcement in full (Somali text as stored), with the guide link of an announcement. */
import { Image, Linking, ScrollView, StyleSheet, View } from 'react-native';
import { AppText, Badge, Button, Card, Screen, ScreenHeader } from '../../components/ui';
import { useTheme } from '../../theme/ThemeProvider';
import { space } from '../../theme/tokens';

import { t } from '../../i18n/index.js';
const CATEGORY = {
  MISSING_CHECK_OUT: t('Missing check-out'),
  ASSIGNMENT: t('Shift assignment'),
  SCHEDULE: t('Schedule change'),
  STATUS: t('School or branch status'),
  ANNOUNCEMENT: t('Kormeer platform announcement'),
  TRANSFER: t('Branch transfer'),
};

export default function NotificationDetailScreen({ navigation, route }) {
  const { colors } = useTheme();
  const item = route.params?.item;
  if (!item) return null;
  return (
    <Screen edges={['top', 'bottom']}>
      <ScreenHeader title={t('Notification')} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content}>
        <Card style={{ gap: space(3) }}>
          <View style={{ flexDirection: 'row' }}>
            <Badge label={CATEGORY[item.category] ?? t('Notification')} tone={item.category === 'STATUS' ? 'warning' : 'info'} />
          </View>
          <AppText variant="section">{item.title}</AppText>
          {item.imageUrl ? <Image source={{ uri: item.imageUrl }} style={styles.image} resizeMode="cover" accessibilityIgnoresInvertColors /> : null}
          <AppText variant="body">{item.body}</AppText>
          <AppText variant="caption" color={colors.fgMuted}>
            {new Date(item.createdAt).toISOString().replace('T', ' ').slice(0, 16)} {t('UTC')}
          </AppText>
          {item.linkUrl ? <Button title={t('Open the guide')} variant="secondary" icon="open-outline" onPress={() => Linking.openURL(item.linkUrl)} /> : null}
        </Card>
        {item.category === 'MISSING_CHECK_OUT' ? (
          <AppText variant="small" color={colors.fgSecondary} style={{ marginTop: space(3) }}>
           {t('This notice changes nothing in your attendance record. Speak to your Manager if something is wrong.')}
          </AppText>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: space(5), paddingTop: 0 },
  image: { width: '100%', height: 180, borderRadius: 12 },
});
