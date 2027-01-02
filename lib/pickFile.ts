import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { mimeOf } from './documents';

/** A file the user chose, still where the picker put it. */
export interface PickedFile {
  uri: string;
  name: string | null;
  mime: string | null;
}

export type FileSource = 'photos' | 'files' | 'camera';

/**
 * A picture or a PDF from Photos, Files or the camera, or null when the user
 * backed out. Without access to the camera it throws, with a text errorText
 * knows.
 */
export async function pickFile(source: FileSource, quality = 0.9): Promise<PickedFile | null> {
  if (source === 'files') {
    const res = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/*'],
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (res.canceled || !res.assets[0]) return null;
    const a = res.assets[0];
    return { uri: a.uri, name: a.name ?? null, mime: a.mimeType ?? mimeOf(a.name ?? a.uri) };
  }
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error('Camera access is off in Settings');
  }
  const res = source === 'camera'
    ? await ImagePicker.launchCameraAsync({ quality })
    : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality });
  if (res.canceled || !res.assets[0]) return null;
  const a = res.assets[0];
  return { uri: a.uri, name: a.fileName ?? null, mime: a.mimeType ?? 'image/jpeg' };
}
