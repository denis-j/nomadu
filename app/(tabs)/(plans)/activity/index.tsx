import { useCallback, useState } from 'react';
import { Alert, Image, Linking, Platform, StyleSheet } from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { PlaceMap } from '../../../../components/activities/PlaceMap';
import { SOURCE_MARK, statusOptions, categoryIcon } from '../../../../components/activities/visuals';
import { SectionLabel } from '../../../../components/visaForm';
import { DetailCard, DetailNotes, DetailRow, DetailSeparator, LinkCard } from '../../../../components/SheetRows';
import { SheetPage } from '../../../../components/SheetPage';
import { StatRow, StatTile } from '../../../../components/StatTile';
import { StopPick } from '../../../../components/StopPick';
import { MissingRoute } from '../../../../components/MissingRoute';
import { Colors } from '../../../../constants/colors';
import { deleteActivity, getActivity, moveActivity, setActivityStatus, type LocalActivity } from '../../../../lib/activities';
import { type ActivityStatus } from '../../../../lib/activityModel';
import { formatAmount } from '../../../../lib/expenseModel';
import { useCloudRefresh } from '../../../../hooks/useCloudRefresh';
import { useTrip } from '../../../../hooks/useTrip';
import { showToast } from '../../../../lib/toast';
import { useTranslation } from '../../../../contexts/LanguageContext';
import { errorText } from '../../../../lib/i18n/errorText';

type Params = { id: string; journeyId: string; readOnly?: string };

function mapsUrl(a: LocalActivity, city: string | undefined): string {
  const name = encodeURIComponent(a.place ?? a.title);
  if (a.latitude !== null && a.longitude !== null) {
    return Platform.OS === 'ios' ? `http://maps.apple.com/?ll=${a.latitude},${a.longitude}&q=${name}` : `geo:${a.latitude},${a.longitude}?q=${name}`;
  }
  const q = encodeURIComponent([a.place ?? a.title, a.address, city].filter(Boolean).join(', '));
  return Platform.OS === 'ios' ? `http://maps.apple.com/?q=${q}` : `geo:0,0?q=${q}`;
}

/**
 * One thing to do, built exactly like a stop's sheet: the picture or the
 * map with a glass plate, the name centred under it, two tiles (the
 * status is a menu) and a third for the price where there is one, a card of
 * facts, the ways out, and the plain words at the end. Each fact stands here
 * once. Nothing is edited here; the pencil leads to the form.
 */
export default function ActivitySheet() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<Params>();
  const router = useRouter();
  const { journey, legs, readOnly } = useTrip(Number(params.journeyId), params.readOnly);
  const [a, setA] = useState<LocalActivity | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    if (params.id) getActivity(params.id).then((x) => setA(x && !x.deleted ? x : null));
  }, [params.id]);
  useCloudRefresh(load);
  useFocusEffect(load);

  const apply = async (work: () => Promise<LocalActivity>, toast?: string) => {
    try {
      setA(await work());
      if (toast) showToast(toast);
    } catch (err: any) {
      showToast(errorText(err, t('plans.couldNotSave')), 'error');
    }
  };

  if (a === undefined || journey === undefined) return <Stack.Screen options={{ title: t('activities.activity') }} />;
  if (a === null || journey === null) return <MissingRoute title={t('activities.activity')} message={t('activities.notHere')} />;

  const mark = SOURCE_MARK[a.source];
  const stop = legs.find((l) => l.sync_id === a.stop_id) ?? null;
  const picture = !!a.image_url && !failed;
  const located = a.latitude !== null && a.longitude !== null;
  const where = a.place && a.place !== a.title ? a.place : null;
  const website = a.url ? a.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') : null;

  const edit = () => router.push({
    pathname: '/(tabs)/(plans)/activity/edit',
    params: { mode: 'manual', id: a.id, journeyId: params.journeyId, journeySyncId: a.journey_id },
  });

  const remove = () => {
    Alert.alert(t('activities.deleteTitle', { title: a.title }), undefined, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteActivity(a.id);
          } catch (err) {
            showToast(errorText(err, t('expenses.couldNotDelete')), 'error');
            return;
          }
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          router.back();
          showToast(t('activities.deleted'));
        },
      },
    ]);
  };

  return (
    <>
      <SheetPage
        kind={t('activities.activity')}
        // As on a stop: the post's picture, or the place on the map.
        hero={picture ? (
          <Image source={{ uri: a.image_url! }} style={StyleSheet.absoluteFill} resizeMode="cover" onError={() => setFailed(true)} />
        ) : located ? (
          <PlaceMap latitude={a.latitude!} longitude={a.longitude!} lift={0} style={StyleSheet.absoluteFill} />
        ) : null}
        tall={picture}
        plate={picture || located ? <Ionicons name={mark?.icon ?? categoryIcon(a.category)} size={18} color={Colors.text} /> : null}
        title={a.title}
        sub={where}
        onEdit={readOnly ? undefined : edit}
        onDelete={readOnly ? undefined : remove}
      >
        {/* The facts, the status one a menu. */}
        <StatRow>
          <StatTile
            label={t('activities.status')}
            value={t(`activityStatus.${a.status}`)}
            options={readOnly ? undefined : statusOptions(t)}
            menuValue={a.status}
            onPick={readOnly ? undefined : (id) => apply(() => setActivityStatus(a.id, id as ActivityStatus))}
          />
          <StatTile label={t('activities.kind')} value={t(`activityCat.${a.category}`)} icon={categoryIcon(a.category)} />
          {a.price !== null && a.currency ? (
            <StatTile label={t('activities.price')} value={a.price === 0 ? t('activities.free') : formatAmount(a.price)} unit={a.price === 0 ? undefined : a.currency} />
          ) : null}
        </StatRow>

        <SectionLabel>{t('activities.details')}</SectionLabel>
        <DetailCard>
          <DetailRow
            icon="location-outline"
            label={t('activities.stop')}
            right={(
              <StopPick
                legs={legs}
                stopId={a.stop_id}
                title={t('activities.moveTo')}
                onPick={readOnly || legs.length === 0 ? undefined : (id) => apply(() => moveActivity(a.id, id), t('activities.moved'))}
              />
            )}
          />
          {a.address ? (
            <>
              <DetailSeparator />
              <DetailRow icon="map-outline" label={t('plans.address')} value={a.address} />
            </>
          ) : null}
          {/* With a post to open, the card below says where it is from. */}
          {mark && !a.source_url ? (
            <>
              <DetailSeparator />
              <DetailRow icon={mark.icon} label={t('activities.from')} value={t(`source.${a.source}`)} />
            </>
          ) : null}
          {a.notes ? (
            <>
              <DetailSeparator />
              <DetailNotes text={a.notes} />
            </>
          ) : null}
        </DetailCard>

        {/* Ways out, the same cards a stop leads to its stay with. */}
        <LinkCard icon="navigate-outline" title={t('activities.directions')} sub={t('activities.openInMaps')} onPress={() => Linking.openURL(mapsUrl(a, stop?.city))} />
        {a.source_url && mark ? (
          <LinkCard icon={mark.icon} title={a.source === 'link' ? t('activities.openPage') : t('activities.openOnSource', { label: t(`source.${a.source}`) })} sub={t('activities.postItCameFrom')} onPress={() => Linking.openURL(a.source_url!)} />
        ) : null}
        {a.url ? (
          <LinkCard icon="globe-outline" title={t('activities.website')} sub={website ?? undefined} onPress={() => Linking.openURL(a.url!)} />
        ) : null}
      </SheetPage>
    </>
  );
}
