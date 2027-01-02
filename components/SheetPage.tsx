import { type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Stack } from 'expo-router';
import RNMapView, { Marker, PROVIDER_DEFAULT } from 'react-native-maps';
import { Colors } from '../constants/colors';
import { Flag } from './Flag';
import { Typography, FontSize } from '../constants/typography';
import { useTranslation } from '../contexts/LanguageContext';
import { HeaderAction } from './HeaderAction';
import { visaFormStyles } from './visaForm';

const hasGlass = isLiquidGlassAvailable();
const Plate = hasGlass ? GlassView : View;
const glassProps = hasGlass ? { glassEffectStyle: 'regular' as const } : {};

/**
 * A sheet that shows one thing (a stop, a stay, a place, an expense). In the
 * bar is the system's own title and at the top right the pencil, where the form
 * it opens has its checkmark. The title is one short line: the name of a city
 * fits, the name of a listing or what somebody typed does not, so there the bar
 * says what it is and the name stands on the page. Then the picture and whatever the sheet has to say about it, on the same margins as a form;
 * deleting is the last line, out of the way.
 */
export function SheetPage({ kind, hero, tall, flag, plate, title, sub, badge, onEdit, onDelete, deleteLabel, children }: {
  /** "Expense", for the bar when the name can be long; the name then stands on the page. */
  kind?: string;
  /** What fills the picture: a map or a photo. */
  hero?: ReactNode;
  /** A photo gets more room than a map. */
  tall?: boolean;
  /** The country of a place: its flag and `sub`, the name, lie on the corner of the picture. */
  flag?: string | null;
  /** Something else on that corner: the icon of a kind. */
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
  const onPicture = !!hero && !!flag;

  return (
    <>
      <Stack.Screen options={{ title: kind ?? title, headerRight: onEdit ? () => <HeaderAction edit onPress={onEdit} label={t('common.edit')} /> : undefined }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[visaFormStyles.content, styles.content]}>
        {hero ? (
          <View style={[styles.picture, tall && styles.pictureTall]}>
            {hero}
            {/* Top, not bottom: Apple's logo on the map must stay visible. */}
            {flag || plate ? (
              <Plate {...glassProps} style={[styles.plate, !hasGlass && styles.plateFallback]}>
                {flag ? <Flag code={flag} size={24} /> : plate}
                {flag && sub ? <Text style={styles.country} numberOfLines={1}>{sub}</Text> : null}
              </Plate>
            ) : null}
          </View>
        ) : null}

        {kind || (sub && !onPicture) ? (
          <View style={styles.head}>
            {kind ? <Text style={styles.name} numberOfLines={3}>{title}</Text> : null}
            {sub && !onPicture ? <Text style={styles.sub}>{sub}</Text> : null}
          </View>
        ) : null}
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
    maxWidth: '80%',
    flexDirection: 'row',
    gap: 8,
    height: 44,
    minWidth: 44,
    borderRadius: 14,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  plateFallback: { backgroundColor: 'rgba(255,255,255,0.9)' },
  head: { alignItems: 'center', gap: 4, paddingVertical: 4, paddingHorizontal: 4 },
  name: { ...Typography.displayMedium, fontSize: FontSize.title1, fontWeight: '700', textAlign: 'center' },
  sub: { ...Typography.titleSmall, fontWeight: '400', color: Colors.textSecondary, textAlign: 'center' },
  country: { ...Typography.titleSmall, fontSize: FontSize.subheadline, flexShrink: 1 },
  badge: { alignItems: 'center' },
  delete: { alignItems: 'center', marginTop: 10, paddingVertical: 14 },
  deleteText: { ...Typography.bodyMedium, color: Colors.error },
});
