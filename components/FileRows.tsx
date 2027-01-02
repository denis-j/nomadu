import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { Colors } from '../constants/colors';
import { Typography } from '../constants/typography';
import { useTranslation } from '../contexts/LanguageContext';
import { isImageMime, isPdfMime } from '../lib/documents';
import type { FileSource, PickedFile } from '../lib/pickFile';
import { FormCard } from './FormField';

/** Where a file can come from, as a card of three rows, in the order of the menus: camera, Photos, Files. */
export function FileSourceRows({ onPick }: { onPick: (source: FileSource) => void }) {
  const { t } = useTranslation();
  return (
    <FormCard>
      <SourceRow icon="camera-outline" title={t('addDoc.takePhoto')} subtitle={t('addDoc.takePhotoSub')} onPress={() => onPick('camera')} />
      <View style={styles.separator} />
      <SourceRow icon="images-outline" title={t('addDoc.fromPhotos')} subtitle={t('addDoc.fromPhotosSub')} onPress={() => onPick('photos')} />
      <View style={styles.separator} />
      <SourceRow icon="folder-open-outline" title={t('addDoc.fromFiles')} subtitle={t('addDoc.fromFilesSub')} onPress={() => onPick('files')} />
    </FormCard>
  );
}

/** The chosen file, with a way to take it out again and, with `onOpen`, to look at it. */
export function FileRow({ file, title, onOpen, onRemove }: { file: PickedFile; title?: string; onOpen?: () => void; onRemove: () => void }) {
  const { t } = useTranslation();
  return (
    <FormCard>
      <View style={styles.pickedRow}>
        <Pressable
          onPress={onOpen}
          disabled={!onOpen}
          accessibilityRole={onOpen ? 'button' : undefined}
          style={({ pressed }) => [styles.pickedMain, pressed && { opacity: 0.55 }]}
        >
          {isImageMime(file.mime) ? (
            <Image source={{ uri: file.uri }} style={styles.thumb} contentFit="cover" />
          ) : (
            <View style={styles.thumbIcon}>
              <Ionicons name="document-text-outline" size={22} color={Colors.text} />
            </View>
          )}
          <View style={styles.text}>
            <Text style={styles.title} numberOfLines={1}>{title ?? file.name ?? t('addDoc.photo')}</Text>
            <Text style={styles.sub} numberOfLines={1}>{isPdfMime(file.mime) ? 'PDF' : isImageMime(file.mime) ? t('addDoc.photo') : t('addDoc.file')}</Text>
          </View>
        </Pressable>
        <Pressable onPress={onRemove} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('addDoc.removeFile')}>
          <Ionicons name="close-circle" size={22} color={Colors.textTertiary} />
        </Pressable>
      </View>
    </FormCard>
  );
}

function SourceRow({ icon, title, subtitle, onPress }: { icon: keyof typeof Ionicons.glyphMap; title: string; subtitle: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      accessibilityRole="button"
      style={({ pressed }) => [styles.sourceRow, pressed && { opacity: 0.55 }]}
    >
      <View style={styles.thumbIcon}>
        <Ionicons name={icon} size={20} color={Colors.text} />
      </View>
      <View style={styles.text}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.sub}>{subtitle}</Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={Colors.textTertiary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sourceRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, minHeight: 60 },
  pickedRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  pickedMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  thumb: { width: 44, height: 44, borderRadius: 10 },
  thumbIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderCurve: 'continuous',
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1, gap: 1 },
  title: { ...Typography.titleSmall, fontWeight: '500' },
  sub: { ...Typography.bodySmall, color: Colors.textSecondary },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(0,0,0,0.08)', marginHorizontal: -20 },
});
