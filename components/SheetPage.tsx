import { type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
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
const glassProps = hasGlass ? { glassEffectStyle: 'regular' as const } : {};

/**
 * A sheet that shows one thing (a stop, a stay, a place, an expense). Its bar
 * is that of every other sheet: what it is in the middle, the pencil at the top
 * right, where the form it opens has its checkmark. Then the picture, the name
 * and whatever the sheet has to say about it, on the same margins as a form;
 * deleting is the last line, out of the way.
 */
export function SheetPage({ kind, hero, tall, plate, title, titleLines, sub, badge, onEdit, onDelete, deleteLabel, children }: {
  /** What it shows, for the bar: "Stop", "Expense". The name itself can be long and stands below. */
  kind: string;
  /** What fills the picture: a map or a photo. Left out, the name is on top. */
  hero?: ReactNode;
  /** A photo gets more room than a map. */
  tall?: boolean;
  /** On the corner of the picture, or above the name without one: the flag, or the kind. */
  plate?: ReactNode;
  title: string;
  titleLines?: number;
  sub?: ReactNode;
  badge?: ReactNode;
  onEdit?: () => void;
  onDelete?: () => void;
  deleteLabel?: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();

  return (
    <>
      <Stack.Screen options={{ title: kind, headerRight: onEdit ? () => <HeaderAction edit onPress={onEdit} label={t('common.edit')} /> : undefined }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[visaFormStyles.content, styles.content]}>
        {hero ? (
          <View style={[styles.picture, tall && styles.pictureTall]}>
            {hero}
            {/* Top, not bottom: Apple's logo on the map must stay visible. */}
            {plate ? <Plate {...glassProps} style={[styles.plate, !hasGlass && styles.plateFallback]}>{plate}</Plate> : null}
          </View>
        ) : null}

        <View style={styles.header}>
          {!hero && plate ? <View style={styles.mark}>{plate}</View> : null}
          <Text style={styles.title} numberOfLines={titleLines}>{title}</Text>
          {sub ? <Text style={styles.sub}>{sub}</Text> : null}
          {badge}
        </View>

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
  header: { alignItems: 'center', paddingVertical: 4, paddingHorizontal: 4, gap: 2 },
  mark: { marginBottom: 8 },
  title: { ...Typography.displayMedium, fontSize: FontSize.title1, fontWeight: '700', textAlign: 'center' },
  sub: { ...Typography.titleSmall, fontWeight: '400', color: Colors.textSecondary, marginTop: 2, textAlign: 'center' },
  delete: { alignItems: 'center', marginTop: 10, paddingVertical: 14 },
  deleteText: { ...Typography.bodyMedium, color: Colors.error },
});
