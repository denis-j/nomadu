import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { WebView } from 'react-native-webview';
import * as Sharing from 'expo-sharing';
import * as Haptics from 'expo-haptics';
import { Colors } from '../constants/colors';
import { Typography } from '../constants/typography';
import { useTranslation } from '../contexts/LanguageContext';
import { documentUri, isImageMime } from '../lib/documents';
import { translate } from '../lib/i18n/translate';
import { showToast } from '../lib/toast';

/**
 * A stored document, full size. Images render through expo-image; everything
 * else goes to a WebView, which on iOS shows PDFs natively.
 */
export function FileViewer({ fileName, mime, missing }: { fileName: string; mime: string | null; missing: boolean }) {
  const { t } = useTranslation();
  const uri = documentUri(fileName);
  if (missing) {
    return (
      <View style={styles.centered}>
        <Ionicons name="alert-circle-outline" size={36} color={Colors.textTertiary} />
        <Text style={styles.missingTitle}>{t('document.fileGone')}</Text>
        <Text style={styles.missingSub}>{t('document.fileGoneSub')}</Text>
      </View>
    );
  }
  if (isImageMime(mime)) {
    return (
      // Pinch to zoom: at the gate the QR code has to be big.
      <ScrollView
        style={styles.image}
        contentContainerStyle={styles.zoomContent}
        maximumZoomScale={5}
        minimumZoomScale={1}
        bouncesZoom
        centerContent
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
      >
        <Image source={{ uri }} style={styles.image} contentFit="contain" />
      </ScrollView>
    );
  }
  return (
    <WebView
      source={{ uri }}
      style={styles.web}
      originWhitelist={['*']}
      allowFileAccess
      allowFileAccessFromFileURLs
      allowingReadAccessToURL={uri.slice(0, uri.lastIndexOf('/'))}
    />
  );
}

/** Hand the file to the system sheet, which is also how it gets to a printer at the hotel desk. */
export async function shareFile(fileName: string, mime: string | null): Promise<void> {
  Haptics.selectionAsync();
  if (!(await Sharing.isAvailableAsync())) {
    showToast(translate('document.sharingUnavailable'), 'error');
    return;
  }
  await Sharing.shareAsync(documentUri(fileName), { mimeType: mime ?? undefined });
}

const styles = StyleSheet.create({
  image: { flex: 1 },
  zoomContent: { flex: 1 },
  web: { flex: 1, backgroundColor: Colors.background },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 8 },
  missingTitle: { ...Typography.titleSmall },
  missingSub: { ...Typography.bodySmall, color: Colors.textSecondary, textAlign: 'center' },
});
