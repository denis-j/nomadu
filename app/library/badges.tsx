import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useTranslation } from '../../contexts/LanguageContext';
import { Stack, useRouter } from 'expo-router';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { Colors } from '../../constants/colors';
import { Typography, FontSize } from '../../constants/typography';
import { BADGE_LIBRARY } from '../../lib/badges';
import { getAllTripsRaw } from '../../lib/database';
import { BadgeShowcase } from '../../components/BadgeShowcase';
import { CountryBadge3DPreview } from '../../components/CountryBadge3D';

const hasGlass = isLiquidGlassAvailable();
const Glass = hasGlass ? GlassView : View;
const glassProps = hasGlass ? { glassEffectStyle: 'regular' as const } : {};

export default function BadgeLibraryScreen() {
  const { t, countryName } = useTranslation();
  const router = useRouter();
  const { width } = useWindowDimensions();
  // Country code to the first day there, null until the trips are read.
  const [firstDays, setFirstDays] = useState<Map<string, string> | null>(null);
  const earned = firstDays ?? new Map<string, string>();

  useEffect(() => {
    getAllTripsRaw().then((trips) => {
      const first = new Map<string, string>();
      for (const trip of trips) {
        const code = trip.country_code.toUpperCase();
        const before = first.get(code);
        if (!before || trip.start_date < before) first.set(code, trip.start_date);
      }
      setFirstDays(first);
    });
  }, []);

  const open = useCallback(
    (code: string) => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      router.push(`/badge/${code}`);
    },
    [router],
  );

  const earnedCount = BADGE_LIBRARY.filter((b) => earned.has(b.code)).length;

  // Sort: earned first (so the collection feels alive on top), then locked
  const sorted = [...BADGE_LIBRARY].sort((a, b) => {
    const ae = earned.has(a.code) ? 1 : 0;
    const be = earned.has(b.code) ? 1 : 0;
    return be - ae;
  });

  return (
    <>
      <Stack.Screen
        options={{
          title: firstDays ? t('badge.count', { count: earnedCount, total: BADGE_LIBRARY.length }) : '',
          headerBackButtonDisplayMode: 'minimal',
          headerTransparent: true,
        }}
      />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        contentInsetAdjustmentBehavior="automatic"
      >
        {firstDays && (
          <View style={styles.showcase}>
            <BadgeShowcase
              items={sorted.map((b) => ({ ...b, earnedOn: firstDays.get(b.code) ?? null }))}
              width={width}
              onOpen={open}
            />
          </View>
        )}

        <View style={styles.grid}>
          {firstDays && sorted.map((b) => {
            const isEarned = earned.has(b.code);
            return (
              <Pressable
                key={b.code}
                disabled={!isEarned}
                onPress={() => open(b.code)}
                style={({ pressed }) => [
                  styles.tileWrap,
                  pressed && isEarned && { opacity: 0.7 },
                ]}
              >
                <Glass
                  {...glassProps}
                  style={[styles.tile, !hasGlass && styles.tileFallback]}
                >
                  {!isEarned && (
                    <View style={styles.lockBubble}>
                      <Ionicons name="lock-closed" size={10} color={Colors.textTertiary} />
                    </View>
                  )}
                  <View style={styles.tileModel}>
                    <CountryBadge3DPreview countryCode={b.code} locked={!isEarned} />
                  </View>
                  <Text
                    style={[
                      styles.tileName,
                      !isEarned && { color: Colors.textSecondary },
                    ]}
                    numberOfLines={1}
                  >
                    {countryName(b.name)}
                  </Text>
                </Glass>
              </Pressable>
            );
          })}
        </View>

        {firstDays && <Text style={styles.hint}>{t('badge.tapHint')}</Text>}
      </ScrollView>
    </>
  );
}

const TILE_WIDTH_PCT = '31.5%';

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { padding: 16, paddingBottom: 60, gap: 14 },

  // From edge to edge, past the padding of the page.
  showcase: { marginHorizontal: -16 },

  // Grid
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  tileWrap: {
    width: TILE_WIDTH_PCT,
    aspectRatio: 0.85,
  },
  tile: {
    flex: 1,
    borderRadius: 18,
    borderCurve: 'continuous',
    overflow: 'hidden',
    padding: 10,
    alignItems: 'center',
    justifyContent: 'flex-start',
    position: 'relative',
  },
  tileFallback: {
    backgroundColor: Colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.border,
  },
  lockBubble: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 22,
    height: 22,
    borderRadius: 7,
    borderCurve: 'continuous',
    backgroundColor: 'rgba(0, 0, 0, 0.05)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  tileModel: {
    width: '100%',
    flex: 1,
    overflow: 'hidden',
    borderRadius: 12,
  },
  hint: {
    ...Typography.caption,
    color: Colors.textTertiary,
    textAlign: 'center',
    marginTop: 6,
    paddingHorizontal: 24,
  },
  tileName: {
    ...Typography.caption,
    fontSize: FontSize.caption2,
    fontWeight: '700',
    color: Colors.text,
    textAlign: 'center',
    marginTop: 6,
  },
});
