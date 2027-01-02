import { type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Stack } from 'expo-router';
import RNMapView, { Marker, PROVIDER_DEFAULT } from 'react-native-maps';
import { Colors } from '../constants/colors';
import { Typography, FontSize } from '../constants/typography';
import { useTranslation } from '../contexts/LanguageContext';
import { HeaderAction } from './HeaderAction';
import { visaFormStyles } from './visaForm';

const hasGlass = isLiquidGlassAvailable();
const Plate = hasGlass ? GlassView : View;
/** A button of the bar with the air around it. */
const BAR_BUTTON = 76;
/** More letters than this and the bar cuts the name (a listing, a post): then it stands in full on the page. */
const BAR_FITS = 26;
const glassProps = hasGlass ? { glassEffectStyle: 'regular' as const } : {};

/**
 * A sheet that shows one thing (a stop, a stay, a place, an expense). Its name
 * is the title in the bar, with a grey line under it, and the pencil is at the
 * top right, where the form it opens has its checkmark. Then the picture and
 * whatever the sheet has to say about it, on the same margins as a form;
 * deleting is the last line, out of the way.
 */
export function SheetPage({ hero, tall, plate, title, sub, badge, onEdit, onDelete, deleteLabel, children }: {
  /** What fills the picture: a map or a photo. */
  hero?: ReactNode;
  /** A photo gets more room than a map. */
  tall?: boolean;
  /** On the corner of the picture: the flag, or the kind. */
  plate?: ReactNode;
  title: string;
  /** Where it is, who paid: one line. */
  sub?: string | null;
  badge?: ReactNode;
  onEdit?: () => void;
  onDelete?: () => void;
  deleteLabel?: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();

  return (
    <>
      <Stack.Screen options={{ title, headerTitle: () => <SheetTitle title={title} sub={sub} />, headerRight: onEdit ? () => <HeaderAction edit onPress={onEdit} label={t('common.edit')} /> : undefined }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[visaFormStyles.content, styles.content]}>
        {hero ? (
          <View style={[styles.picture, tall && styles.pictureTall]}>
            {hero}
            {/* Top, not bottom: Apple's logo on the map must stay visible. */}
            {plate ? <Plate {...glassProps} style={[styles.plate, !hasGlass && styles.plateFallback]}>{plate}</Plate> : null}
          </View>
        ) : null}

        {title.length > BAR_FITS ? <Text style={styles.fullName}>{title}</Text> : null}
        {badge ? <View style={styles.badge}>{badge}</View> : null}

        {children}

        {onDelete ? (
          <TouchableOpacity style={styles.delete} onPress={onDelete} activeOpacity={0.5} accessibilityRole="button">
            <Text style={styles.deleteText}>{deleteLabel ?? t('common.delete')}</Text>
          </TouchableOpacity>
        ) : null}
      </ScrollView>
    </>
  );
}

/** Name and grey line in the bar, centred between its two buttons. */
function SheetTitle({ title, sub }: { title: string; sub?: string | null }) {
  const { width } = useWindowDimensions();
  return (
    <View style={[styles.bar, { maxWidth: width - 2 * BAR_BUTTON }]}>
      <Text style={styles.title} numberOfLines={1} accessibilityRole="header">{title}</Text>
      {sub ? <Text style={styles.sub} numberOfLines={1}>{sub}</Text> : null}
    </View>
  );
}

/** A city and its surroundings, to look at only: the picture of a stop, a stay and a city. */
export function SheetMap({ latitude, longitude }: { latitude: number; longitude: number }) {
  return (
    <RNMapView
      style={StyleSheet.absoluteFill}
      provider={PROVIDER_DEFAULT}
      initialRegion={{ latitude, longitude, latitudeDelta: 0.4, longitudeDelta: 0.4 }}
      scrollEnabled={false}
      zoomEnabled={false}
      pitchEnabled={false}
      rotateEnabled={false}
    >
      <Marker coordinate={{ latitude, longitude }} />
    </RNMapView>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 60 },
  picture: {
    height: 210,
    borderRadius: 20,
    borderCurve: 'continuous',
    overflow: 'hidden',
    backgroundColor: Colors.surfaceSecondary,
  },
  pictureTall: { height: 280 },
  plate: {
    position: 'absolute',
    top: 12,
    left: 12,
    height: 44,
    minWidth: 44,
    borderRadius: 14,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  plateFallback: { backgroundColor: 'rgba(255,255,255,0.9)' },
  bar: { alignItems: 'center' },
  title: { ...Typography.titleSmall, fontSize: FontSize.body, textAlign: 'center' },
  sub: { ...Typography.bodySmall, color: Colors.textSecondary, textAlign: 'center' },
  fullName: { ...Typography.titleMedium, textAlign: 'center', paddingHorizontal: 4 },
  badge: { alignItems: 'center' },
  delete: { alignItems: 'center', marginTop: 10, paddingVertical: 14 },
  deleteText: { ...Typography.bodyMedium, color: Colors.error },
});
