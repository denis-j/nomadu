import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { CloudyButton } from '../../components/CloudyButton';
import { Flag } from '../../components/Flag';
import { StatRow, StatTile } from '../../components/StatTile';
import { Avatar } from '../../components/TravellerAvatars';
import { Colors } from '../../constants/colors';
import { Typography } from '../../constants/typography';
import { useAuth } from '../../hooks/useAuth';
import { useSubscription } from '../../hooks/useSubscription';
import { getJourneyBySyncId, parseDate } from '../../lib/database';
import { toYmd, formatDayRange } from '../../lib/days';
import { joinJourney, myName, previewInvite, setPendingInvite, type InvitePreview } from '../../lib/sharing';
import { pullSharedJourneysFromCloud } from '../../lib/sync';
import { showToast } from '../../lib/toast';
import { useTranslation } from '../../contexts/LanguageContext';
import { useChanged, useDiscardGuard } from '../../hooks/useDiscardGuard';
import { FormCard, FormField } from '../../components/FormField';
import { errorText } from '../../lib/i18n/errorText';
import { ownerNameOf } from '../../lib/members';

type TFunc = (key: string, params?: Record<string, string | number>) => string;

const hasGlass = isLiquidGlassAvailable();
const Glass = hasGlass ? GlassView : View;
const glassProps = hasGlass ? { glassEffectStyle: 'regular' as const } : {};

/** "Nov 10 – 13" inside a month, "Nov 28 – Dec 2" across one, as on the itinerary. */
function fmtRange(start: string, end: string): string {
  return formatDayRange(start, end);
}

/** "in 49 days", "Tomorrow", "Under way": when the trip starts, from today. */
function startsIn(start: string | null, t: TFunc): { label: string; value: string; unit?: string } {
  if (!start) return { label: t('join.starts'), value: t('join.noDates') };
  const days = Math.round((parseDate(start).getTime() - parseDate(toYmd(new Date())).getTime()) / 86_400_000);
  if (days < 0) return { label: t('join.trip'), value: t('join.underWay') };
  if (days === 0) return { label: t('join.starts'), value: t('join.today') };
  if (days === 1) return { label: t('join.starts'), value: t('join.tomorrow') };
  return { label: t('join.starts'), value: t('join.inDays', { days }), unit: t('join.days') };
}

/**
 * The end of an invite link: `nomady://join/{code}`.
 *
 * What the trip is, who is asking, and one button. The name field is the
 * only question, because it is what the others will see in the wallet and
 * an email account has no name on it. Signed out, the code is kept and the
 * sheet comes back once the tabs are up (see the tabs layout).
 */
export default function JoinTripScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { code } = useLocalSearchParams<{ code: string }>();
  const { user, loading: authLoading } = useAuth();

  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [error, setError] = useState<{ text: string; retry: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [name, setName] = useState(myName());
  const [busy, setBusy] = useState(false);
  const leave = useDiscardGuard(useChanged([name]), { androidSheet: true, saving: busy });

  const known = ownerNameOf(preview?.owner_name);
  const ownerName = known ?? t('activities.yourFriend');

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setPendingInvite(code ?? null);
      return;
    }
    // Still to come over the tabs, see below.
    if (!code || !router.canGoBack()) return;
    setError(null);
    previewInvite(code)
      .then(setPreview)
      .catch((err: any) => {
        // Only the server can say that an invite is dead. Without a
        // connection nothing is known about it, and it can be tried again.
        const dead = err?.code === 'functions/not-found' || err?.code === 'functions/invalid-argument';
        setError({ text: errorText(err, t(dead ? 'join.inviteInvalid' : 'join.couldNotLoad')), retry: !dead });
      });
  }, [code, user, authLoading, attempt, router]);

  // Without Pro the paywall takes this screen's place (app/_layout.tsx).
  // Then the invite is kept as well, and comes back after the purchase.
  // Whoever joined or closed the sheet is done with it, checked or not.
  const { isPro, loading: subLoading, checkedFor } = useSubscription(user?.uid ?? null);
  const settled = useRef(false);
  const entitled = !!user && isPro && !subLoading && checkedFor === user.uid;
  if (entitled) settled.current = true;
  useEffect(() => () => {
    if (code && !settled.current) setPendingInvite(code);
  }, [code]);

  // The link opened while the app was closed: with nothing below it the sheet
  // came up as a page, under the status bar, and its cross led nowhere. So the
  // tabs first, which bring the invite back, as after signing in.
  useEffect(() => {
    if (!entitled || !code || router.canGoBack()) return;
    setPendingInvite(code).then(() => router.replace('/(tabs)' as any));
  }, [entitled, code, router]);

  // Close this sheet first and push once it is gone: a page pushed while
  // a sheet is still up is laid out in the space behind the sheet.
  const openTrip = async (syncId: string) => {
    settled.current = true;
    const local = await getJourneyBySyncId(syncId);
    leave();
    setTimeout(() => router.push((local ? `/(tabs)/(plans)/${local.id}` : '/(tabs)/(plans)') as any), 350);
  };

  const join = async () => {
    if (!user || !preview || busy) return;
    if (!name.trim()) {
      showToast(t('join.tellName'), 'error');
      return;
    }
    setBusy(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      const joined = await joinJourney(code!, name.trim());
      await pullSharedJourneysFromCloud(user.uid);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast(t('join.youAreOn', { title: preview.title }));
      await openTrip(joined.journey_id);
    } catch (err: any) {
      showToast(errorText(err, t('join.couldNotJoin')), 'error');
      setBusy(false);
    }
  };

  const close = () => {
    settled.current = true;
    router.back();
  };

  const starts = startsIn(preview?.start_date ?? null, t);
  const nights = preview?.start_date && preview.end_date
    ? Math.round((parseDate(preview.end_date).getTime() - parseDate(preview.start_date).getTime()) / 86_400_000) + 1
    : 0;

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {!user && !authLoading && (
          <Text style={styles.hint}>{t('join.signInToCome')}</Text>
        )}
        {error && (
          <View style={styles.center}>
            <Ionicons name="link-outline" size={28} color={Colors.textTertiary} />
            <Text style={styles.hint}>{error.text}</Text>
            {error.retry && (
              <CloudyButton onPress={() => setAttempt((n) => n + 1)} style={styles.cta} innerStyle={styles.ctaInner}>
                <Text style={styles.ctaText}>{t('common.retry')}</Text>
              </CloudyButton>
            )}
          </View>
        )}
        {user && !preview && !error && (
          <View style={styles.center}>
            <ActivityIndicator color={Colors.textTertiary} />
          </View>
        )}
        {preview && (
          <>
            {/* The inviter, with the face they carry on the trip itself. */}
            <View style={styles.whoRow}>
              <Avatar person={{ label: ownerName, account: true, owner: true, seed: preview.owner_avatar }} size={44} animated />
              <View style={styles.whoText}>
                <Text style={styles.who}>{t('join.invitesYou', { name: ownerName })}</Text>
                <Text style={styles.title}>{preview.title}</Text>
              </View>
            </View>
            {/* The trip in three numbers, as on a stop's sheet */}
            <StatRow style={styles.stats}>
              <StatTile label={t('join.duration')} value={`${nights}`} unit={nights === 1 ? t('join.day') : t('join.days')} />
              <StatTile label={t('join.stops')} value={`${preview.stops.length}`} />
              <StatTile {...starts} />
            </StatRow>

            <Glass {...glassProps} style={[styles.card, !hasGlass && styles.cardFallback]}>
              {preview.stops.slice(0, 6).map((s, i) => (
                <View key={i}>
                  {i > 0 && <View style={styles.separator} />}
                  <View style={styles.stopRow}>
                    <Flag code={s.country_code} size={20} />
                    <Text style={styles.stopCity} numberOfLines={1}>{s.city}</Text>
                    {s.start_date && s.end_date ? (
                      <Text style={styles.stopDates}>{fmtRange(s.start_date, s.end_date)}</Text>
                    ) : null}
                  </View>
                </View>
              ))}
              {preview.stops.length > 6 && (
                <>
                  <View style={styles.separator} />
                  <Text style={styles.more}>{t('join.andMore', { count: preview.stops.length - 6 })}</Text>
                </>
              )}
            </Glass>

            {preview.is_owner || preview.is_member ? (
              <CloudyButton onPress={() => openTrip(preview.journey_id)} style={styles.cta} innerStyle={styles.ctaInner}>
                <Text style={styles.ctaText}>{preview.is_owner ? t('join.thisIsYourTrip') : t('join.openTrip')}</Text>
              </CloudyButton>
            ) : (
              <>
                <FormCard>
                  <FormField
                    value={name}
                    onChangeText={setName}
                    placeholder={t('join.yourName')}
                    autoCapitalize="words"
                    autoCorrect={false}
                    returnKeyType="done"
                    onSubmitEditing={join}
                  />
                </FormCard>
                <CloudyButton onPress={join} style={styles.cta} innerStyle={styles.ctaInner}>
                  <Text style={styles.ctaText}>{busy ? t('join.joining') : t('join.comeAlong')}</Text>
                </CloudyButton>
                <Text style={styles.foot}>
                  {known ? t('join.foot', { name: known }) : t('join.footFriend')}
                </Text>
              </>
            )}
          </>
        )}
        <Pressable onPress={close} hitSlop={10} style={styles.close} accessibilityLabel={t('join.close')}>
          <Ionicons name="close" size={22} color={Colors.textSecondary} />
        </Pressable>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingTop: 32, gap: 14, paddingBottom: 60 },
  center: { alignItems: 'center', gap: 10, paddingVertical: 40 },
  hint: { ...Typography.body, color: Colors.textSecondary, textAlign: 'center' },
  whoRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingRight: 32 },
  whoText: { flex: 1, gap: 1 },
  who: { ...Typography.bodySmall, color: Colors.textSecondary },
  title: { ...Typography.titleLarge },
  stats: { marginTop: 2 },
  card: {
    borderRadius: 18,
    borderCurve: 'continuous',
    paddingHorizontal: 16,
    overflow: 'hidden',
    backgroundColor: Colors.surface,
  },
  cardFallback: { borderWidth: StyleSheet.hairlineWidth, borderColor: Colors.border },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: Colors.border, marginLeft: 30 },
  stopRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 13 },
  stopCity: { ...Typography.titleSmall, fontWeight: '500', flex: 1 },
  stopDates: { ...Typography.bodySmall, color: Colors.textSecondary, fontVariant: ['tabular-nums'] },
  more: { ...Typography.bodySmall, color: Colors.textTertiary, paddingVertical: 13 },
  cta: { width: '100%', marginTop: 6 },
  ctaInner: { justifyContent: 'center' },
  ctaText: { ...Typography.buttonLarge, color: Colors.cloudyButtonText, textAlign: 'center' },
  foot: { ...Typography.bodySmall, color: Colors.textTertiary, textAlign: 'center', paddingHorizontal: 12 },
  close: { position: 'absolute', top: 14, right: 20 },
});
