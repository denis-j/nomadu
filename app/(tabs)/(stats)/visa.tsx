import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ActivityIndicator, Linking, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { formatDay, formatDaySmart } from '../../../lib/days';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { useNavigation, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useVisaTracker } from '../../../hooks/useVisaTracker';
import { Colors } from '../../../constants/colors';
import { Typography, FontSize } from '../../../constants/typography';
import { CloudyButton } from '../../../components/CloudyButton';
import { CardNote, DaysMeter, Footnote, PassportLine, TrackerCard } from '../../../components/TrackerParts';
import { todayStr, visaGroup, VisaStatus } from '../../../lib/visaCalculations';
import { hasNoExpiry } from '../../../lib/userVisas';
import { getCountryName } from '../../../utils/geography';
import { useTranslation } from '../../../contexts/LanguageContext';
import { EmptyState } from '../../../components/EmptyState';
import { Dropdown } from '../../../components/Dropdown';
import { OfferCard } from '../../../components/SheetRows';
import { useVisasFromTrips } from '../../../hooks/useVisaSuggestions';
import { showActionSheet } from '../../../lib/actionSheet';
import { errorText } from '../../../lib/i18n/errorText';
import { pickFile, type FileSource } from '../../../lib/pickFile';
import { showToast } from '../../../lib/toast';
import { setPendingVisaFile, VISA_PHOTO_QUALITY } from '../../../lib/visaFile';

type TFunc = (key: string, params?: Record<string, string | number>) => string;

const hasGlass = isLiquidGlassAvailable();
const Glass = hasGlass ? GlassView : View;
const glassProps = hasGlass ? { glassEffectStyle: 'regular' as const } : {};

/** True when the visa is past its own expiry date, as opposed to used up. */
function isDateExpired(visa: VisaStatus): boolean {
  if (!visa.validUntil || hasNoExpiry(visa.validUntil)) return false;
  return visa.validUntil < todayStr();
}

function getStatusLabel(visa: VisaStatus, t: TFunc): string {
  // A spent single-entry visa is 'expired' too, but "Used" is what happened.
  if (visa.singleEntryUsed && !isDateExpired(visa)) return t('visa.statusUsed');
  switch (visa.status) {
    case 'exceeded': return t('visa.statusExceeded');
    case 'critical': return t('visa.statusCritical');
    case 'warning': return t('visa.statusWarning');
    // "OK" said nothing: is it running, does it start later, or is this just a rule with days to spare?
    case 'ok':
      if (!visa.isUserVisa) return t('visa.statusWithin');
      return visa.validFrom && visa.validFrom > todayStr()
        ? t('visa.statusFrom', { date: formatDaySmart(visa.validFrom) })
        : t('visa.statusValid');
    case 'visa_needed': return t('visa.statusVisaNeeded');
    case 'expired': return t('visa.statusExpired');
  }
}

/** The one country of a trip, null when it has several and it could be any. */
function onlyCountry(codes: string | null): string | null {
  return codes && !codes.includes(',') ? codes : null;
}

function getStatusColor(status: VisaStatus['status']): string {
  switch (status) {
    case 'exceeded': return Colors.error;
    case 'critical': return Colors.error;
    case 'warning': return Colors.warning;
    case 'ok': return Colors.success;
    case 'visa_needed': return Colors.textSecondary;
    case 'expired': return Colors.error;
  }
}

/** The card's name: the Schengen zone has none in the country table, so it gets its own. */
function useVisaName() {
  const { t, countryName } = useTranslation();
  return (visa: VisaStatus) => (visa.destinationCode === 'SCHENGEN' ? t('visa.schengen') : countryName(visa.destination));
}

function VisaCard({ visa, onPress, onOpenFile }: { visa: VisaStatus; onPress?: () => void; onOpenFile?: () => void }) {
  const { t } = useTranslation();
  const nameOf = useVisaName();
  const status = { label: getStatusLabel(visa, t), color: getStatusColor(visa.status) };
  // Your own visa keeps the name you gave it; an auto rule's label is English
  // data, and the pill and the count below already say what it means.
  const subtitle = visa.isUserVisa ? visa.ruleLabel.split(' · ')[0] : undefined;
  const card = (children: React.ReactNode) => (
    <TrackerCard code={visa.destinationCode} name={nameOf(visa)} subtitle={subtitle} status={status} onPress={onPress}>
      {children}
      {visa.hasFile && onOpenFile && (
        <Pressable
          hitSlop={6}
          accessibilityRole="button"
          onPress={(e) => {
            e.stopPropagation?.();
            onOpenFile();
          }}
          style={styles.fileLink}
        >
          <Ionicons name="document-text-outline" size={14} color={Colors.textSecondary} />
          <Text style={styles.sourceLink}>{t('visaDoc.open')}</Text>
        </Pressable>
      )}
    </TrackerCard>
  );

  if (visa.status === 'visa_needed') {
    return card(
      <>
        <CardNote>{t('visa.addToTrack')}</CardNote>
        {onPress && (
          <CloudyButton onPress={onPress} compact innerStyle={styles.ctaInner}>
            <Text style={styles.ctaText}>{t('visa.addVisa')}</Text>
          </CloudyButton>
        )}
      </>,
    );
  }

  if (visa.status === 'expired') {
    return card(
      <CardNote>
        {isDateExpired(visa)
          ? t('visa.expiredOn', { date: formatDay(visa.validUntil) })
          : visa.singleEntryUsed
            ? t('visa.singleEntryUsed', { date: formatDay(visa.leftOn) })
            : t('visa.expiredShort')}
      </CardNote>,
    );
  }

  // Per-stay rules stop counting on exit. Showing an empty bar would suggest
  // the allowance is running and unused; naming the exit date is the truth.
  const stayOver = !!visa.leftOn && visa.daysUsed === 0;

  return card(
    <>
      {visa.daysAllowed > 0 && stayOver ? (
        <CardNote>
          {t('visa.counterReset', { date: formatDay(visa.leftOn) })}
          {visa.lastStayDays ? t('visa.lastStay', { used: visa.lastStayDays, allowed: visa.daysAllowed }) : ''}
        </CardNote>
      ) : visa.daysAllowed > 0 ? (
        <DaysMeter
          used={visa.daysUsed}
          allowed={visa.daysAllowed}
          detail={visa.windowDays ? t('visa.ruleWindow', { window: visa.windowDays }) : t('visa.rulePerStay')}
          color={status.color}
        />
      ) : (
        visa.validUntil && (
          <CardNote>
            {hasNoExpiry(visa.validUntil) ? t('visa.noExpiry') : t('visa.validUntil', { date: formatDay(visa.validUntil) })}
          </CardNote>
        )
      )}
      {!visa.isUserVisa && <SourceFooter visa={visa} hint={!!onPress} />}
    </>,
  );
}

/**
 * Shown on auto-rule cards (not user-visas): "Verified YYYY-MM-DD" + a tappable
 * "Open official source" link. Reduces our liability surface by making it
 * obvious that the data is a reference estimate, not the destination's word.
 */
function SourceFooter({ visa, hint }: { visa: VisaStatus; hint: boolean }) {
  const { t } = useTranslation();
  if (!visa.lastVerified && !visa.source && !hint) return null;
  return (
    <View style={styles.sourceFooter}>
      <View style={styles.sourceRow}>
        {visa.lastVerified && (
          <Text style={styles.sourceText}>{t('visa.verified', { date: formatDay(visa.lastVerified) })}</Text>
        )}
        {visa.source && (
          <Pressable
            hitSlop={6}
            onPress={(e) => {
              e.stopPropagation?.();
              Linking.openURL(visa.source!);
            }}
          >
            <Text style={styles.sourceLink}>{t('visa.openSource')}</Text>
          </Pressable>
        )}
      </View>
      {hint && <Text style={styles.sourceText}>{t('visa.overrideHint')}</Text>}
    </View>
  );
}

const groupOf = visaGroup;

function SectionHeader({
  title,
  count,
  collapsed,
  onToggle,
}: {
  title: string;
  count: number;
  collapsed?: boolean;
  onToggle?: () => void;
}) {
  const body = (
    <>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.sectionMeta}>
        <Text style={styles.sectionCount}>{count}</Text>
        {onToggle && (
          <Ionicons
            name={collapsed ? 'chevron-down' : 'chevron-up'}
            size={14}
            color={Colors.textTertiary}
          />
        )}
      </View>
    </>
  );

  if (!onToggle) {
    return <View style={styles.sectionHeader}>{body}</View>;
  }
  return (
    <Pressable
      onPress={onToggle}
      hitSlop={8}
      style={({ pressed }) => [styles.sectionHeader, pressed && { opacity: 0.6 }]}
    >
      {body}
    </Pressable>
  );
}

const VISA_DISCLAIMER_SEEN_KEY = '@visa_disclaimer_seen';

export default function VisaScreen() {
  const { t, countryName } = useTranslation();
  const { visaStatuses, loading, citizenshipCode, citizenshipCountry, refresh } = useVisaTracker();
  const [refreshing, setRefreshing] = useState(false);
  const [showFirstRunDisclaimer, setShowFirstRunDisclaimer] = useState(false);
  const [showPastCountries, setShowPastCountries] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(VISA_DISCLAIMER_SEEN_KEY).then((seen) => {
      if (!seen) setShowFirstRunDisclaimer(true);
    });
  }, []);

  const dismissFirstRunDisclaimer = useCallback(async () => {
    await AsyncStorage.setItem(VISA_DISCLAIMER_SEEN_KEY, '1');
    setShowFirstRunDisclaimer(false);
  }, []);
  const router = useRouter();
  const navigation = useNavigation();

  const fromTrips = useVisasFromTrips();

  // The document first, the form after, with what it says filled in.
  const goToFile = useCallback(async (source: FileSource, country?: string) => {
    try {
      const picked = await pickFile(source, VISA_PHOTO_QUALITY);
      if (!picked) return;
      setPendingVisaFile(picked);
      router.push({ pathname: '/(tabs)/(stats)/visa-edit', params: { fromFile: '1', ...(country ? { country } : {}) } });
    } catch (err) {
      showToast(errorText(err, t('addDoc.couldNotOpen')), 'error');
    }
  }, [router, t]);

  // By hand, adding walks the three-step flow; editing opens the single-screen
  // form. A card of a country already answers the first step.
  const goToManual = useCallback((countryCode?: string) => {
    if (!countryCode) {
      router.push('/(tabs)/(stats)/visa-new/country');
      return;
    }
    router.push({
      pathname: '/(tabs)/(stats)/visa-new/stay',
      params: { code: countryCode, name: getCountryName(countryCode) ?? countryCode },
    });
  }, [router]);

  const goToAdd = useCallback((countryCode?: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    showActionSheet(
      {
        title: t('visaDoc.addTitle'),
        message: t('visaDoc.addHint'),
        options: [t('visaDoc.fromFiles'), t('visaDoc.fromPhotos'), t('visaDoc.takePhoto'), t('visaDoc.manual'), t('common.cancel')],
        cancelButtonIndex: 4,
      },
      (i) => {
        if (i === 0) goToFile('files', countryCode);
        else if (i === 1) goToFile('photos', countryCode);
        else if (i === 2) goToFile('camera', countryCode);
        else if (i === 3) goToManual(countryCode);
      },
    );
  }, [goToFile, goToManual, t]);

  const goToEdit = useCallback((id: number) => {
    Haptics.selectionAsync();
    router.push(`/(tabs)/(stats)/visa-edit?id=${id}`);
  }, [router]);

  const goToTripDocument = useCallback((d: (typeof fromTrips.documents)[number]) => {
    // The trip's country, for when the document cannot be read; with several it could be any.
    const country = onlyCountry(d.journey_countries);
    router.push({
      pathname: '/(tabs)/(stats)/visa-edit',
      params: { documentId: String(d.id), ...(country ? { country } : {}) },
    });
  }, [router]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <Dropdown
          right
          title={t('visaDoc.addHint')}
          options={[
            { id: 'files', label: t('visaDoc.fromFiles'), icon: 'doc' },
            { id: 'photos', label: t('visaDoc.fromPhotos'), icon: 'photo.on.rectangle' },
            { id: 'camera', label: t('visaDoc.takePhoto'), icon: 'camera' },
            { id: 'manual', label: t('visaDoc.manual'), icon: 'square.and.pencil' },
          ]}
          onPick={(id) => (id === 'manual' ? goToManual() : goToFile(id as FileSource))}
        >
          <View accessibilityRole="button" accessibilityLabel={t('visa.addVisa')} style={styles.addButton}>
            <Ionicons name="add" size={26} color={Colors.text} />
          </View>
        </Dropdown>
      ),
    });
  }, [navigation, goToManual, goToFile, t]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await Promise.all([refresh(), new Promise((r) => setTimeout(r, 800))]);
    setRefreshing(false);
  }, [refresh]);

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (!citizenshipCode) {
    return (
      <EmptyState
        icons={[{ name: 'earth', color: '#A6B4C2' }, { name: 'person', color: '#4DC1FF' }, { name: 'document-text', color: '#A6B4C2' }]}
        title={t('visa.noCitizenshipTitle')}
        subtitle={t('visa.noCitizenshipSubtitle')}
        primary={{ label: t('visa.setPassport'), onPress: () => router.push('/(tabs)/(stats)/passport') }}
      />
    );
  }

  if (visaStatuses.length === 0 && fromTrips.documents.length === 0) {
    return (
      <EmptyState
        icons={[{ name: 'calendar', color: '#A6B4C2' }, { name: 'document-text', color: '#4DC1FF' }, { name: 'airplane', color: '#A6B4C2' }]}
        title={t('visa.noVisasTitle')}
        subtitle={t('visa.noVisasSubtitle')}
        primary={{ label: t('visa.addVisa'), icon: 'add-circle-outline', onPress: () => goToAdd() }}
      />
    );
  }

  const active = visaStatuses.filter((v) => groupOf(v) === 'active');
  const expiredVisas = visaStatuses.filter((v) => groupOf(v) === 'expiredVisa');
  // Most recently left first: the country you were in last month is the one
  // you are most likely to be looking for.
  const pastCountries = visaStatuses
    .filter((v) => groupOf(v) === 'pastCountry')
    .sort((a, b) => (b.leftOn ?? '').localeCompare(a.leftOn ?? ''));

  const renderCard = (visa: VisaStatus) => (
    <VisaCard
      key={visa.isUserVisa ? `uv-${visa.userVisaId}` : visa.destinationCode}
      visa={visa}
      onPress={visa.isUserVisa && visa.userVisaId
        ? () => goToEdit(visa.userVisaId!)
        : visa.destinationCode !== 'SCHENGEN'
          ? () => goToAdd(visa.destinationCode)
          : visa.status === 'visa_needed'
            ? () => goToAdd()
            : undefined}
      onOpenFile={visa.userVisaId ? () => router.push({ pathname: '/(tabs)/(stats)/visa-file', params: { id: String(visa.userVisaId) } }) : undefined}
    />
  );

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
    >
      <PassportLine
        code={citizenshipCode}
        country={countryName(citizenshipCountry)}
        onPress={() => router.push('/(tabs)/(stats)/passport')}
      />

      {fromTrips.documents.map((d) => (
        <OfferCard
          key={`trip-${d.id}`}
          code={onlyCountry(d.journey_countries)}
          title={t('visaDoc.fromTrip')}
          sub={t('visaDoc.fromTripSub', { trip: d.journey_title })}
          action={t('visaDoc.takeOver')}
          onPress={() => goToTripDocument(d)}
          onDismiss={() => fromTrips.hide(d)}
        />
      ))}

      {active.map(renderCard)}

      {expiredVisas.length > 0 && (
        <>
          <SectionHeader title={t('visa.expiredVisas')} count={expiredVisas.length} />
          {expiredVisas.map(renderCard)}
        </>
      )}

      {pastCountries.length > 0 && (
        <>
          <SectionHeader
            title={t('visa.countriesLeft')}
            count={pastCountries.length}
            collapsed={!showPastCountries}
            onToggle={() => {
              Haptics.selectionAsync();
              setShowPastCountries((v) => !v);
            }}
          />
          {showPastCountries && pastCountries.map(renderCard)}
        </>
      )}

      <Footnote text={t('visa.footnote')} link={t('visa.openIata')} url="https://www.iatatravelcentre.com/" />

      <FirstRunDisclaimerModal
        visible={showFirstRunDisclaimer}
        onDismiss={dismissFirstRunDisclaimer}
      />
    </ScrollView>
  );
}

function FirstRunDisclaimerModal({ visible, onDismiss }: { visible: boolean; onDismiss: () => void }) {
  const { t } = useTranslation();
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      presentationStyle="overFullScreen"
      onRequestClose={onDismiss}
    >
      <View style={styles.modalBackdrop}>
        <Glass
          {...glassProps}
          style={[styles.modalCard, !hasGlass && styles.modalCardFallback]}
        >
          <View style={styles.modalIconWrap}>
            <Ionicons name="information-circle" size={32} color={Colors.cloudyButtonText} />
          </View>
          <Text style={styles.modalTitle}>{t('visa.modalTitle')}</Text>
          <Text style={styles.modalBody}>
            {t('visa.modalBody')}
          </Text>
          <CloudyButton
            onPress={onDismiss}
            style={styles.modalButton}
            innerStyle={styles.modalButtonInner}
          >
            <Text style={styles.modalButtonText}>{t('visa.understand')}</Text>
          </CloudyButton>
        </Glass>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 120,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  addButton: { padding: 4 },
  fileLink: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start' },
  ctaInner: { justifyContent: 'center' },
  ctaText: { ...Typography.button, fontWeight: '700', color: Colors.cloudyButtonText },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    marginTop: 14,
  },
  sectionTitle: { ...Typography.sectionLabel },
  sectionMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  sectionCount: {
    ...Typography.labelStrong,
    color: Colors.textTertiary,
  },
  sourceFooter: {
    gap: 4,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(0,0,0,0.08)',
  },
  sourceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  sourceText: {
    ...Typography.caption,
    fontVariant: ['tabular-nums'],
  },
  sourceLink: {
    ...Typography.caption,
    color: Colors.textSecondary,
    fontWeight: '600',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(11, 37, 65, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 28,
    borderCurve: 'continuous',
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 22,
    alignItems: 'center',
    gap: 10,
    overflow: 'hidden',
    backgroundColor: 'rgba(255, 255, 255, 0.78)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.7)',
  },
  modalCardFallback: {
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderColor: Colors.border,
  },
  modalIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(77, 193, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  modalTitle: {
    ...Typography.brandDisplay,
    fontSize: FontSize.title2,
    textAlign: 'center',
  },
  modalBody: {
    ...Typography.body,
    fontSize: FontSize.subheadline,
    color: Colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 8,
  },
  modalButton: {
    marginTop: 4,
    width: '100%',
  },
  modalButtonInner: {
    justifyContent: 'center',
  },
  modalButtonText: {
    ...Typography.buttonLarge,
    color: Colors.cloudyButtonText,
    textAlign: 'center',
  },
});
