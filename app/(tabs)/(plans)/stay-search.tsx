import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { initialWindowMetrics } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { EmptyState } from '../../../components/EmptyState';
import { MissingRoute } from '../../../components/MissingRoute';
import { SearchSeen, animateFoot } from '../../../components/staySeen';
import { ListingVerdict, reasonText, shortReason } from '../../../components/stayVerdict';
import { Colors, sheetBackground } from '../../../constants/colors';
import { Typography } from '../../../constants/typography';
import { useTranslation } from '../../../contexts/LanguageContext';
import { useAccommodation } from '../../../hooks/useAccommodations';
import { changeAccommodation, newPlaceId } from '../../../lib/accommodations';
import { EMPTY_REQUIREMENTS, defaultStay } from '../../../lib/accommodationModel';
import { errorText } from '../../../lib/i18n/errorText';
import { criteriaOf, isAirbnb, judge, listingIdOf, listingUrl, optionInput, resumedUrl, samePass, searchKey, searchUrl, tally } from '../../../lib/stayFinder';
import { currentSearch, setRejected, takeIn, useHunt } from '../../../lib/stayFinderStore';
import { STAY_READER, parseMessage, type PageMessage } from '../../../lib/stayReader';
import { addPlace } from '../../../lib/stayPlan';
import { showToast } from '../../../lib/toast';

/** The window's own: inside the tabs the safe area also counts the tab bar, which this page covers. */
const BOTTOM = Math.max(initialWindowMetrics?.insets.bottom ?? 0, 12);

type Params = {
  stopSyncId: string;
  journeySyncId: string;
  city: string;
  country: string;
  countryCode: string;
  start: string;
  end: string;
};

/**
 * Airbnb, with Nomadu reading along. The page is Airbnb's own and the person
 * turns it; at its foot stands how much of the search has been seen, and on a
 * listing whether it is what was asked for. What counts as a yes or a no is
 * in lib/stayFinder.ts.
 */
export default function StaySearchScreen() {
  const { t, language } = useTranslation();
  const router = useRouter();
  const params = useLocalSearchParams<Params>();
  const complete = !!params.stopSyncId && !!params.journeySyncId && !!params.start && !!params.end && !!params.city;
  const { plan, loaded, setPlan } = useAccommodation(params.stopSyncId);
  const hunt = useHunt(params.stopSyncId ?? '');

  const web = useRef<WebView>(null);
  const [page, setPage] = useState<{ type: PageMessage['type']; id: string | null; read: boolean }>({ type: 'search', id: null, read: false });
  const [loads, setLoads] = useState(0);
  const [failed, setFailed] = useState(false);
  /** The listing that was loaded again because its data was missing, and whether that is still under way. */
  const again = useRef<{ id: string; pending: boolean } | null>(null);
  /** A place tapped in the foot is on its way: nothing else may be loaded over it. */
  const opening = useRef(false);
  /** The foot under the results is unfolded. */
  const [unfolded, setUnfolded] = useState(false);
  /** A page that failed was asked for again; a page that came through clears it. */
  const retried = useRef(false);
  const canGoBack = useRef(false);
  const saving = useRef(false);

  const criteria = useMemo(() => {
    const stay = plan ? { check_in: plan.check_in, check_out: plan.check_out } : defaultStay({ start_date: params.start ?? '', end_date: params.end ?? '' });
    return criteriaOf(plan?.requirements ?? EMPTY_REQUIREMENTS, stay, 'EUR');
  }, [plan, params.start, params.end]);

  // Where one left off, as long as it is still the same search and the same day.
  const fresh = searchUrl(params.city ?? '', params.country ?? '', criteria, language);
  const urlFor = (wanted: string) => {
    const known = hunt?.searches[searchKey(wanted, criteria.currency) ?? ''];
    return samePass(known, new Date().toISOString()) ? resumedUrl(wanted, known.url) : wanted;
  };
  const ready = loaded && hunt !== null;
  const [start, setStart] = useState<{ fresh: string; url: string } | null>(null);
  if (ready && !start) setStart({ fresh, url: urlFor(fresh) });
  const source = useMemo(() => (start ? { uri: start.url } : undefined), [start?.url]); // eslint-disable-line react-hooks/exhaustive-deps

  const keptIds = useMemo(() => new Set((plan?.options ?? []).map((o) => listingIdOf(o.url)).filter((id): id is string => !!id)), [plan]);

  // The verdicts on Airbnb's cards. What is still open stays without one: nothing to say is not a verdict.
  const marks = useMemo(() => {
    const out: Record<string, { tone: string; label: string }> = {};
    for (const facts of Object.values(hunt?.places ?? {})) {
      const j = judge(facts, criteria);
      const short = shortReason(j, t);
      if (j.verdict === 'out') out[facts.id] = { tone: 'out', label: short ?? t('finder.out') };
      else if (keptIds.has(facts.id)) out[facts.id] = { tone: 'fits', label: t('finder.kept') };
      else if (j.verdict !== 'open') out[facts.id] = { tone: j.verdict, label: t(`finder.${j.verdict}`) };
      else if (j.reasons.some((r) => r.key === 'priceNear')) out[facts.id] = { tone: 'check', label: short ?? t('finder.check') };
    }
    return JSON.stringify(out);
  }, [hunt, criteria, keptIds, t]);
  useEffect(() => {
    web.current?.injectJavaScript(`window.__nomadu && window.__nomadu.set(${marks}); true;`);
  }, [marks, loads, page.type]);

  const fold = useCallback((open: boolean) => {
    Haptics.selectionAsync();
    animateFoot();
    setUnfolded(open);
  }, []);
  const openUrl = useCallback((url: string) => web.current?.injectJavaScript(`location.href = ${JSON.stringify(url)}; true;`), []);
  // Other wishes, another search. Not over a listing one is reading: then once one is back at the results.
  useEffect(() => {
    if (!start || start.fresh === fresh || page.type === 'listing' || opening.current) return;
    openUrl(urlFor(fresh));
    setStart({ fresh, url: start.url });
    // The new results are what one wants to see, and the foot would grow under the finger while they load.
    setUnfolded(false);
  }, [start, fresh, page]); // eslint-disable-line react-hooks/exhaustive-deps

  // Android's back button folds the foot, then turns Airbnb's pages back, before it leaves.
  useFocusEffect(useCallback(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (unfolded && page.type === 'search') {
        fold(false);
        return true;
      }
      if (!canGoBack.current) return false;
      web.current?.goBack();
      return true;
    });
    return () => sub.remove();
  }, [unfolded, fold, page.type]));

  const onMessage = (e: WebViewMessageEvent) => {
    retried.current = false;
    if (!isAirbnb(e.nativeEvent.url)) {
      // The App Store, a sign-in page: the verdict on the listing before must not stand under it.
      opening.current = false;
      setPage({ type: 'other', id: null, read: false });
      return;
    }
    const m = parseMessage(e.nativeEvent.data);
    if (!m) return;
    const id = m.type === 'listing' ? m.id : null;
    if (m.type === 'listing') opening.current = false;
    if (m.type === 'listing' && !m.complete) {
      if (m.loading) {
        setPage({ type: 'listing', id, read: true });
        return;
      }
      // Airbnb swapped the page in without its data: loaded once as a page of its own it has them.
      if (again.current?.id !== id) {
        again.current = { id: m.id, pending: true };
        setPage({ type: 'listing', id, read: true });
        web.current?.reload();
        return;
      }
      if (again.current.pending) return;
    } else {
      again.current = null;
    }
    setPage({ type: m.type, id, read: m.type !== 'listing' || m.complete });
    takeIn(params.stopSyncId, m, criteria.currency, new Date().toISOString());
  };

  const facts = page.id ? hunt?.places[page.id] ?? null : null;

  const reject = () => {
    if (!facts) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setRejected(params.stopSyncId, facts.id, !facts.rejected);
    if (!facts.rejected) web.current?.goBack();
  };
  const keep = async () => {
    if (!facts || saving.current) return;
    saving.current = true;
    try {
      const doubts = judge(facts, criteria).reasons.filter((r) => r.level !== 'ok' && r.key !== 'rejected').map((r) => reasonText(r, facts, criteria, t));
      const place = { ...optionInput(facts, criteria, new Date().toISOString()), risks: doubts.join('\n').slice(0, 500) || null };
      const id = newPlaceId();
      setPlan(await changeAccommodation(params.journeySyncId, { sync_id: params.stopSyncId, start_date: params.start, end_date: params.end }, (p) => addPlace(p, place, id)));
      if (facts.rejected) setRejected(params.stopSyncId, facts.id, false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast(t('finder.keptToast'));
    } catch (err: any) {
      showToast(errorText(err, t('plans.couldNotSave')), 'error');
    } finally {
      saving.current = false;
    }
  };
  const openNeeds = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({ pathname: '/(tabs)/(plans)/stay-requirements', params } as any);
  };
  const openPlace = (id: string) => {
    opening.current = true;
    fold(false);
    openUrl(listingUrl(id, criteria));
  };

  const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/(plans)' as any));
  // Nothing closes a full screen modal but what it brings itself, the one without a stop included.
  const header = (
    <Stack.Screen
      options={{
        title: t('finder.title'),
        headerLeft: () => (
          <Pressable onPress={close} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('finder.close')}>
            <Ionicons name="close" size={24} color={Colors.text} />
          </Pressable>
        ),
      }}
    />
  );
  if (!complete) return <>{header}<MissingRoute title={t('finder.title')} message={t('plans.stayGone')} /></>;

  const search = currentSearch(hunt, new Date().toISOString());

  return (
    <View style={styles.screen}>
      {header}
      <View style={styles.web}>
        {source && (
          <WebView
            ref={web}
            source={source}
            style={styles.web}
            originWhitelist={['https://*', 'about:*']}
            injectedJavaScript={STAY_READER}
            onMessage={onMessage}
            onLoadEnd={() => {
              if (again.current) again.current.pending = false;
              setLoads((n) => n + 1);
            }}
            onNavigationStateChange={(nav) => { canGoBack.current = nav.canGoBack; }}
            onError={() => {
              // A connection that dropped for a moment: once more before saying so.
              if (!retried.current) {
                retried.current = true;
                web.current?.reload();
                return;
              }
              opening.current = false;
              setFailed(true);
            }}
            renderError={() => <View style={StyleSheet.absoluteFill} />}
            onContentProcessDidTerminate={() => web.current?.reload()}
            allowsBackForwardNavigationGestures
            setSupportMultipleWindows={false}
          />
        )}
        {/* Over the page, not instead of it: trying again goes on where one was. */}
        {failed && (
          <View style={styles.offline}>
            <EmptyState
              icons={[{ name: 'bed', color: '#A6B4C2' }, { name: 'cloud-offline', color: '#4DC1FF' }, { name: 'search', color: '#A6B4C2' }]}
              title={t('finder.offline')}
              subtitle={t('finder.offlineSub')}
              primary={{ label: t('finder.retry'), onPress: () => { setFailed(false); web.current?.reload(); } }}
            />
          </View>
        )}
      </View>

      {!failed && (
        <View style={styles.foot}>
          {page.type === 'listing' && facts && page.read ? (
            <ListingVerdict
              key={facts.id}
              facts={facts}
              judgement={judge(facts, criteria)}
              criteria={criteria}
              kept={keptIds.has(facts.id)}
              onReject={reject}
              onKeep={keep}
            />
          ) : page.type === 'listing' ? (
            <Pressable disabled={page.read} onPress={() => web.current?.reload()} accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
              {page.read ? <ActivityIndicator color={Colors.textSecondary} /> : <Ionicons name="refresh" size={24} color={Colors.textSecondary} />}
              <View style={styles.texts}>
                <Text style={styles.title}>{t(page.read ? 'finder.reading' : 'finder.notRead')}</Text>
                <Text style={styles.sub}>{t(page.read ? 'finder.readingSub' : 'finder.notReadSub')}</Text>
              </View>
            </Pressable>
          ) : page.type === 'other' ? (
            <Pressable onPress={() => openUrl(urlFor(fresh))} accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
              <Ionicons name="arrow-back" size={22} color={Colors.text} />
              <View style={styles.texts}>
                <Text style={styles.title}>{t('finder.toSearch')}</Text>
                <Text style={styles.sub}>{t('finder.toSearchSub')}</Text>
              </View>
            </Pressable>
          ) : (
            <SearchSeen
              count={tally(hunt?.places ?? {}, search, criteria)}
              search={search}
              criteria={criteria}
              open={unfolded}
              onToggle={() => fold(!unfolded)}
              onNeeds={openNeeds}
              onOpen={openPlace}
            />
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: sheetBackground },
  web: { flex: 1, backgroundColor: Colors.white },
  offline: { ...StyleSheet.absoluteFillObject, backgroundColor: sheetBackground },
  foot: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: BOTTOM, backgroundColor: sheetBackground, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  pressed: { opacity: 0.6 },
  texts: { flex: 1, gap: 2 },
  title: { ...Typography.cardTitle },
  sub: { ...Typography.cardMeta, color: Colors.textSecondary },
});
