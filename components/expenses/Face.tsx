import { StyleSheet, View } from 'react-native';
import { Avatar, type AvatarPerson } from '../TravellerAvatars';

const SIZE = 26;

/** The face in front of a name where money is shared. Who has left the trip has none any more; the room stays, so the names keep one edge. */
export function Face({ person }: { person: AvatarPerson | null | undefined }) {
  return person ? <Avatar person={person} size={SIZE} /> : <View style={styles.blank} />;
}

const styles = StyleSheet.create({
  blank: { width: SIZE, height: SIZE },
});
