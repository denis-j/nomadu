import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Flag } from './Flag';
import { Colors, systemColor } from '../constants/colors';
import { Typography, FontSize } from '../constants/typography';

/**
 * What a form is about, above its fields: the flag, the name with a grey line
 * under it, and in the pill the one thing that changes while it is filled in
 * (how long, until when). The same on every form and step that is about a
 * place; a form that starts empty has none.
 */
export function FormHead({ code, title, sub, pill }: {
  /** The country; without one a document stands in for the flag. */
  code?: string | null;
  title: string;
  sub?: string;
  pill?: string;
}) {
  return (
    <View style={styles.row}>
      {code ? (
        <Flag code={code} size={26} />
      ) : (
        <View style={styles.noFlag}>
          <Ionicons name="document-text-outline" size={15} color={Colors.textTertiary} />
        </View>
      )}
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
        {sub ? <Text style={styles.sub} numberOfLines={1}>{sub}</Text> : null}
      </View>
      {pill ? (
        <View style={styles.pill}>
          <Text style={styles.pillText}>{pill}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 2 },
  noFlag: {
    width: 26,
    height: 20,
    borderRadius: 4,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surfaceSecondary,
  },
  text: { flex: 1, gap: 1 },
  title: { ...Typography.titleSmall, fontWeight: '600' },
  sub: { ...Typography.bodySmall, color: Colors.textSecondary },
  pill: {
    backgroundColor: systemColor('systemGray5'),
    borderRadius: 20,
    borderCurve: 'continuous',
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  pillText: {
    fontSize: FontSize.footnote,
    fontWeight: '700',
    color: systemColor('label'),
    fontVariant: ['tabular-nums'],
  },
});
