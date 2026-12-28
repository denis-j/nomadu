import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useHeaderHeight } from '@react-navigation/elements';
import Ionicons from '@expo/vector-icons/Ionicons';
import { FileViewer, shareFile } from '../../../components/FileViewer';
import { MissingRoute } from '../../../components/MissingRoute';
import { Colors } from '../../../constants/colors';
import { useTranslation } from '../../../contexts/LanguageContext';
import { documentExists } from '../../../lib/documents';
import { getUserVisaById, type UserVisa } from '../../../lib/userVisas';

/** The document of a visa, to show at the border. */
export default function VisaFileScreen() {
  const { t } = useTranslation();
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  // The sheet's header floats over the page; a PDF would start underneath it.
  const headerHeight = useHeaderHeight();
  const [visa, setVisa] = useState<UserVisa | null | undefined>(undefined);

  useEffect(() => {
    (Number.isFinite(id) ? getUserVisaById(id) : Promise.resolve(null)).then(setVisa);
  }, [id]);

  if (visa === null || (visa && !visa.file_name)) return <MissingRoute title={t('document.title')} message={t('document.gone')} />;

  const missing = !!visa?.file_name && !documentExists(visa.file_name);
  return (
    <>
      <Stack.Screen
        options={{
          title: visa?.label ?? '',
          headerRight: () => (
            <Pressable
              onPress={() => visa?.file_name && shareFile(visa.file_name, visa.file_mime)}
              hitSlop={8}
              disabled={!visa || missing}
              accessibilityRole="button"
              accessibilityLabel={t('document.shareDocument')}
            >
              <Ionicons name="share-outline" size={22} color={Colors.text} />
            </Pressable>
          ),
        }}
      />
      <View style={[styles.container, { paddingTop: headerHeight }]}>
        {visa?.file_name && <FileViewer fileName={visa.file_name} mime={visa.file_mime} missing={missing} />}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
});
