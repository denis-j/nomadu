import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { FormScrollView } from '../../../components/FormScrollView';
import { SOURCE_MARK, categoryIcon } from '../../../components/activities/visuals';
import { MoneyRow, TextArea, TextRow, amountText, parseAmount, parseLink } from '../../../components/accommodationForm';
import { Flag } from '../../../components/Flag';
import { FormField } from '../../../components/FormField';
import { MissingRoute } from '../../../components/MissingRoute';
import { PillRow } from '../../../components/PillRow';
import { Card, ChoiceRow, Hint, SectionLabel, visaFormStyles } from '../../../components/visaForm';
import { Colors } from '../../../constants/colors';
import { Typography } from '../../../constants/typography';
import { addActivity, getActivitiesForJourney, getActivity, moveActivity, updateActivity, type LocalActivity } from '../../../lib/activities';
import { ACTIVITY_CATEGORIES, firstUrl, normalizeActivity, sameFind, type ActivityCategory } from '../../../lib/activityModel';
import { importActivityLink, type ImportedActivity, type LinkImport } from '../../../lib/ai';
import { currencyForCountry } from '../../../lib/currencies';
import { getJourneyWithLegs, type JourneyLeg } from '../../../lib/database';
import { formatDayRange } from '../../../lib/days';
import { showToast } from '../../../lib/toast';
import { track } from '../../../lib/analytics';
import { useTranslation } from '../../../contexts/LanguageContext';
import { useChanged, useDiscardGuard } from '../../../hooks/useDiscardGuard';
import { HeaderAction } from '../../../components/HeaderAction';
import { errorText } from '../../../lib/i18n/errorText';

type Params = {
  mode: 'link' | 'manual';
  journeyId: string;
  journeySyncId: string;
  /** Opened from one stop: what is added lands there unless said otherwise. */
  stopSyncId?: string;
  /** An existing activity: the same form, filled in. */
  id?: string;
};

/**
 * The system's own paste button where there is one (iOS 16+). Reading the
 * clipboard from code makes iOS ask "Allow paste?" every time; the system
 * button is the user's own tap and never asks.
 */
const Clipboard = requireOptionalNativeModule('ExpoClipboard')
  ? (require('expo-clipboard') as typeof import('expo-clipboard'))
  : null;
const PasteButton = Clipboard?.isPasteButtonAvailable ? Clipboard.ClipboardPasteButton : null;

/**
 * Adding to the things to do, as the other forms of a trip: glass cards
 * whose fields name themselves, a grey label only over a choice, a
 * checkmark to save. From a post (paste the link, see the places found in
 * it, keep the ones you want) or by hand (a name, the kind, the stop, where
 * and what it costs). Editing is the same form with the fields filled in.
 */
export default function ActivityAddSheet() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<Params>();
  const [legs, setLegs] = useState<JourneyLeg[]>([]);
  const [existing, setExisting] = useState<LocalActivity | null | undefined>(params.id ? undefined : null);

  useEffect(() => {
    if (params.journeyId) getJourneyWithLegs(Number(params.journeyId)).then((j) => setLegs(j?.legs ?? []));
  }, [params.journeyId]);
  useEffect(() => {
    if (params.id) getActivity(params.id).then((a) => setExisting(a && !a.deleted ? a : null));
  }, [params.id]);

  if (!params.journeySyncId) return <MissingRoute title={t('nav.thingsToDo')} message={t('documents.tripGone')} />;
  if (params.id && existing === null) return <MissingRoute title={t('nav.thingsToDo')} message={t('activities.notHere')} />;
  if (existing === undefined) return <Stack.Screen options={{ title: t('activities.edit') }} />;

  const defaultStop = params.stopSyncId ?? null;
  return params.mode === 'manual' || existing
    ? <ManualForm journeySyncId={params.journeySyncId} legs={legs} defaultStop={defaultStop} existing={existing} />
    : <LinkAdd journeySyncId={params.journeySyncId} legs={legs} defaultStop={defaultStop} />;
}

// ─── Which stop ──────────────────────────────────────────────────────────────

const FLAG = 18;

/** As wide as the flags above it, so the names stay in one line. */
function StopMark({ icon }: { icon: keyof typeof Ionicons.glyphMap }) {
  return (
    <View style={styles.stopMark}>
      <Ionicons name={icon} size={18} color={Colors.textSecondary} />
    </View>
  );
}

/** The stops as choice rows with their flags, "no stop" last. `children` is a choice before them. */
function StopChoices({ legs, value, onPick, children }: { legs: JourneyLeg[]; value: string | null; onPick: (id: string | null) => void; children?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <>
      <SectionLabel>{t('activities.stop')}</SectionLabel>
      <Card>
        {children}
        {legs.filter((l) => l.sync_id).map((l) => (
          <ChoiceRow
            key={l.sync_id}
            leading={<Flag code={l.country_code} size={FLAG} />}
            title={l.city}
            subtitle={formatDayRange(l.start_date, l.end_date)}
            selected={value === l.sync_id}
            onPress={() => onPick(l.sync_id!)}
          />
        ))}
        <ChoiceRow leading={<StopMark icon="pin-outline" />} title={t('activities.notPlaced')} selected={value === null} onPress={() => onPick(null)} last />
      </Card>
    </>
  );
}

// ─── By hand, and editing ────────────────────────────────────────────────────

function ManualForm({ journeySyncId, legs, defaultStop, existing }: { journeySyncId: string; legs: JourneyLeg[]; defaultStop: string | null; existing: LocalActivity | null }) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(existing?.title ?? '');
  const [category, setCategory] = useState<ActivityCategory>(existing?.category ?? 'sight');
  const [place, setPlace] = useState(existing?.place ?? '');
  const [address, setAddress] = useState(existing?.address ?? '');
  const [url, setUrl] = useState(existing?.url ?? '');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [stop, setStop] = useState<string | null>(existing ? existing.stop_id : defaultStop);
  const [price, setPrice] = useState(amountText(existing?.price ?? null));
  const [currency, setCurrency] = useState(existing?.price == null ? '' : existing.currency ?? '');
  const [saving, setSaving] = useState(false);
  // The currency only counts with a price.
  const close = useDiscardGuard(useChanged([title, category, place, address, url, notes, stop, price, price && currency]), { saving });
  // Without a stop the trip's first one, as for an expense.
  const at = legs.find((l) => l.sync_id === stop) ?? legs[0];
  const suggested = existing?.currency ?? currencyForCountry(at?.country_code) ?? 'EUR';

  const save = async () => {
    if (saving || !title.trim()) return;
    setSaving(true);
    try {
      const amount = parseAmount(price, currency);
      const fields = {
        title,
        category,
        place: place || null,
        address: address || null,
        url: parseLink(url),
        // An emptied price takes its currency along.
        price: amount,
        currency: amount === null ? null : currency || suggested,
        notes: notes.trim() || null,
      };
      if (existing) {
        // A place renamed is looked up again: the old point was for the old name.
        const placeChanged = (place || null) !== existing.place || (address || null) !== existing.address;
        await updateActivity(existing.id, { ...fields, ...(placeChanged && { latitude: null, longitude: null }) });
        if (stop !== existing.stop_id) await moveActivity(existing.id, stop);
      } else {
        await addActivity(journeySyncId, stop, { ...fields, source: 'manual' });
        track({ name: 'activity_added', props: { source: 'manual' } });
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      close();
      showToast(t('plans.saved'));
    } catch (err: any) {
      showToast(errorText(err, t('plans.couldNotSave')), 'error');
      setSaving(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: existing ? t('activities.edit') : t('activities.addSomething'), headerRight: () => <HeaderAction onPress={save} label={t('common.save')} disabled={!title.trim()} busy={saving} /> }} />
      <FormScrollView contentContainerStyle={visaFormStyles.content}>
        <Card>
          <FormField
            value={title}
            onChangeText={setTitle}
            placeholder={t('activities.namePlaceholder')}
            autoFocus={!existing}
            returnKeyType="done"
          />
        </Card>

        <SectionLabel>{t('activities.kind')}</SectionLabel>
        <PillRow
          bleed={20}
          options={ACTIVITY_CATEGORIES.map((c) => ({
            key: c,
            label: t(`activityCat.${c}`),
            icon: categoryIcon(c),
            active: c === category,
            onPress: () => setCategory(c),
          }))}
        />

        {legs.length > 1 && <StopChoices legs={legs} value={stop} onPick={setStop} />}

        <Card>
          <TextRow label={t('activities.place')} value={place} onCommit={setPlace} live autoCapitalize="words" />
          <TextRow label={t('plans.address')} value={address} onCommit={setAddress} live />
          <TextRow label={t('activities.website')} value={url} onCommit={setUrl} live keyboardType="url" autoCapitalize="none" />
          <MoneyRow label={t('activities.price')} amount={price} currency={currency} suggested={suggested} onCommit={(a, c) => { setPrice(a); setCurrency(c); }} live last />
        </Card>

        <Card>
          <TextArea value={notes} onCommit={setNotes} live placeholder={t('activities.notesPlaceholder')} last />
        </Card>
      </FormScrollView>
    </>
  );
}

// ─── From a post ─────────────────────────────────────────────────────────────

/**
 * What a post without places is kept as: a page or a video has a title of its
 * own, a reel only its first line. Cut between two words, not within one.
 */
function postTitle({ source, title = null, caption, author }: LinkImport): string | null {
  const line = caption?.split('\n')[0]?.trim() || null;
  const text = (source === 'tiktok' || source === 'instagram' ? line || title : title || line) || author;
  if (!text || text.length <= 100) return text;
  const space = text.lastIndexOf(' ', 99);
  return `${text.slice(0, space > 40 ? space : 99)}…`;
}

/** 'guess' keeps what the post said per place; a stop id puts them all there; null leaves them unplaced. */
type Placement = 'guess' | string | null;

function LinkAdd({ journeySyncId, legs, defaultStop }: { journeySyncId: string; legs: JourneyLeg[]; defaultStop: string | null }) {
  const { t } = useTranslation();
  const [url, setUrl] = useState('');
  const [reading, setReading] = useState(false);
  const [result, setResult] = useState<LinkImport | null>(null);
  const [picks, setPicks] = useState<{ item: ImportedActivity; on: boolean; saved: boolean }[]>([]);
  const [placement, setPlacement] = useState<Placement>(defaultStop);
  const [saving, setSaving] = useState(false);
  const close = useDiscardGuard(!!url.trim() || !!result, { saving });
  // Left while the post was still being read: what comes of it is nobody's business any more.
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => { left.current = true; };
  }, []);

  const pasted = (text: string) => {
    const found = firstUrl(text);
    if (found) setUrl(found);
    else showToast(t('activities.noLinkClipboard'), 'error');
  };

  const read = async () => {
    if (reading) return;
    const link = firstUrl(url.trim());
    if (!link) {
      showToast(t('activities.pasteLinkError'), 'error');
      return;
    }
    setReading(true);
    try {
      const stops = legs
        .filter((l) => l.sync_id)
        .map((l) => ({ id: l.sync_id!, city: l.city, country: l.country, start_date: l.start_date, end_date: l.end_date }));
      const res = await importActivityLink(link, stops);
      // The same post again: what it gave the first time is not taken twice.
      const before = (await getActivitiesForJourney(journeySyncId)).filter((a) => a.source_url === res.source_url);
      if (left.current) return;
      track({ name: 'activity_link_imported', props: { source: res.source, found: res.activities.length } });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setResult(res);
      setPicks(res.activities.map((item) => {
        const saved = before.some((a) => sameFind(a, item));
        return { item, on: !saved, saved };
      }));
      // Where the post put them, when it could; else where the page was opened from.
      setPlacement(res.activities.some((x) => x.stop_id) ? 'guess' : defaultStop);
    } catch (err: any) {
      if (left.current) return;
      showToast(errorText(err, t('activities.couldNotReadPost')), 'error');
    } finally {
      setReading(false);
    }
  };

  const chosen = picks.filter((p) => p.on);
  const keepPost = picks.length === 0;
  const cityOf = (id: string | null) => legs.find((l) => l.sync_id === id)?.city ?? null;
  const stopFor = (item: ImportedActivity) => (placement === 'guess' ? item.stop_id ?? defaultStop : placement);
  // "Hamburg · 2, Lisbon · 1": what the post said, summed up for its choice row.
  const guessLine = (() => {
    const counts = new Map<string, number>();
    for (const p of chosen.length > 0 ? chosen : picks) {
      const city = cityOf(p.item.stop_id) ?? cityOf(defaultStop) ?? t('activities.notPlaced');
      counts.set(city, (counts.get(city) ?? 0) + 1);
    }
    return [...counts].map(([city, n]) => (picks.length > 1 ? `${city} · ${n}` : city)).join(', ');
  })();

  const save = async () => {
    if (!result || saving) return;
    const items = keepPost
      ? [{ title: postTitle(result) || t('activities.savedPost'), category: 'other' as ActivityCategory, place: null, address: null, stop_id: null, notes: result.caption }]
      : chosen.map((p) => p.item);
    if (items.length === 0) return;
    setSaving(true);
    try {
      const entries = items.map((item) => ({
        stop: stopFor(item),
        fields: {
          title: item.title,
          category: item.category,
          place: item.place,
          address: item.address,
          notes: item.notes,
          source: result.source,
          source_url: result.source_url,
          image_url: result.image_url,
        },
      }));
      // All or none: one refused half way left the first ones there, and the next try added them again.
      for (const { fields } of entries) normalizeActivity(fields);
      for (const { stop, fields } of entries) await addActivity(journeySyncId, stop, fields);
      track({ name: 'activity_added', props: { source: result.source } });
      close();
      showToast(items.length === 1 ? t('plans.saved') : t('activities.countSaved', { count: items.length }));
    } catch (err: any) {
      showToast(errorText(err, t('plans.couldNotSave')), 'error');
      setSaving(false);
    }
  };

  return (
    <>
      {/* A link needs half a screen; the places found need the whole one. */}
      <Stack.Screen options={{ title: !result ? t('activities.fromPost') : keepPost ? t('activities.thePost') : t('activities.foundInPost'), sheetAllowedDetents: result ? [0.9, 1.0] : [0.46], headerRight: () => (result
        ? <HeaderAction onPress={save} label={keepPost ? t('activities.keepAsIdea') : t('common.save')} disabled={!keepPost && chosen.length === 0} busy={saving} />
        : <HeaderAction onPress={read} label={t('activities.findPlaces')} next disabled={!url.trim()} busy={reading} />) }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={result ? visaFormStyles.content : styles.linkContent} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        {!result ? (
          <>
            <Card>
              <FormField
                value={url}
                onChangeText={setUrl}
                placeholder={t('activities.linkPlaceholder')}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                returnKeyType="go"
                onSubmitEditing={read}
                trailing={url ? (
                  <Pressable onPress={() => setUrl('')} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('activities.clear')}>
                    <Ionicons name="close-circle" size={18} color={Colors.textTertiary} />
                  </Pressable>
                ) : PasteButton ? (
                  <PasteButton
                    onPress={(data) => { if (data.type === 'text') pasted(data.text); }}
                    acceptedContentTypes={['plain-text', 'url']}
                    displayMode="iconAndLabel"
                    cornerStyle="capsule"
                    backgroundColor={Colors.text}
                    foregroundColor={Colors.white}
                    style={styles.pasteSystem}
                  />
                ) : null}
              />
            </Card>
            <Hint>{t('activities.linkHint')}</Hint>
          </>
        ) : (
          <>
            <SectionLabel>{t('activities.thePost')}</SectionLabel>
            <Card>
              <View style={styles.postRow}>
                {result.image_url ? (
                  <Image source={{ uri: result.image_url }} style={styles.postCover} contentFit="cover" />
                ) : (
                  <View style={styles.postCoverEmpty}>
                    <Ionicons name="link" size={18} color={Colors.text} />
                  </View>
                )}
                <View style={styles.postText}>
                  {result.author ? <Text style={styles.postAuthor} numberOfLines={1}>{result.author}</Text> : null}
                  <Text style={styles.postCaption} numberOfLines={3}>{result.caption ?? result.source_url}</Text>
                </View>
              </View>
            </Card>

            {keepPost ? (
              <Hint>{t('activities.noPlacesHint')}</Hint>
            ) : (
              <>
                <SectionLabel>{picks.length === 1 ? t('activities.onePlaceFound') : t('activities.placesFound', { count: picks.length })}</SectionLabel>
                <Card>
                  {picks.map((p, i) => (
                    <ChoiceRow
                      key={`${p.item.title}-${i}`}
                      title={p.item.title}
                      subtitle={p.saved ? t('activities.alreadySaved') : [t(`activityCat.${p.item.category}`), p.item.place && p.item.place !== p.item.title ? p.item.place : null].filter(Boolean).join(' · ')}
                      selected={p.on}
                      onPress={() => setPicks((prev) => prev.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))}
                      last={i === picks.length - 1}
                    />
                  ))}
                </Card>
                {chosen.length > 0 && <Hint>{t('activities.tapToLeaveOut')}</Hint>}
              </>
            )}

            {legs.length > 0 && (
              <StopChoices legs={legs} value={placement} onPick={setPlacement}>
                {!keepPost && picks.some((p) => p.item.stop_id) && (
                  <ChoiceRow
                    leading={<StopMark icon={SOURCE_MARK[result.source]?.icon ?? 'link'} />}
                    title={t('activities.wherePostSays')}
                    subtitle={guessLine}
                    selected={placement === 'guess'}
                    onPress={() => setPlacement('guess')}
                  />
                )}
              </StopChoices>
            )}

            <View style={styles.footer}>
              <Pressable onPress={() => { setResult(null); setPicks([]); setUrl(''); }} style={styles.secondary}>
                <Text style={styles.secondaryText}>{t('activities.anotherLink')}</Text>
              </Pressable>
            </View>
          </>
        )}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  // A flag is 1.6 times as wide as it is high.
  stopMark: { width: FLAG * 1.6, alignItems: 'center' },

  // The link step alone: no room kept for a tab bar the half sheet never meets.
  linkContent: { padding: 20, gap: 14, paddingBottom: 28 },
  // The system control needs room for its icon and word; squeezed, it draws a blank.
  pasteSystem: { width: 118, height: 36 },

  footer: { marginTop: 10, gap: 10 },
  secondary: { alignSelf: 'center', paddingVertical: 6 },
  secondaryText: { ...Typography.titleSmall, color: Colors.textSecondary, fontWeight: '500' },

  postRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  postCover: { width: 44, height: 56, borderRadius: 10, backgroundColor: Colors.surfaceSecondary },
  postCoverEmpty: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderCurve: 'continuous',
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  postText: { flex: 1, gap: 2 },
  postAuthor: { ...Typography.titleSmall, fontWeight: '500' },
  postCaption: { ...Typography.bodySmall, color: Colors.textSecondary, lineHeight: 18 },
});
