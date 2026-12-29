import { Stack } from 'expo-router/stack';
import { sheetBackground, sheetWithHeader } from '../../../constants/colors';
import { useTranslation } from '../../../contexts/LanguageContext';
import { freeTouches } from '../../../components/TouchRelease';

export default function PlansStack() {
  const { t } = useTranslation();
  return (
    <Stack screenListeners={freeTouches}>
      <Stack.Screen
        name="index"
        options={{
          title: t('nav.journeys'),
          headerLargeTitle: true,
        }}
      />
      <Stack.Screen
        name="[id]"
        options={{
          // The trip draws its own bar over the map (back disc, morphing
          // title chip, add disc): a native header title cannot grow into
          // the travellers panel. Set here so the first frame is right.
          headerShown: false,
          headerBackTitle: t('nav.journeys'),
          title: '',
        }}
      />
      <Stack.Screen
        name="add-stop"
        options={{
          presentation: 'formSheet',
          headerShown: false,
          sheetGrabberVisible: true,
          sheetAllowedDetents: [1.0],
          contentStyle: { backgroundColor: sheetBackground },
        }}
      />
      <Stack.Screen
        name="stop-info"
        options={{
          // Like a stay's sheet: the map is the header, and the sheet opens
          // full so map, stats and details are all there at once.
          headerShown: false,
          presentation: 'formSheet',
          sheetGrabberVisible: true,
          sheetAllowedDetents: [1.0],
          contentStyle: { backgroundColor: sheetBackground },
        }}
      />
      <Stack.Screen
        name="edit-stop"
        options={{
          presentation: sheetWithHeader,
          sheetGrabberVisible: true,
          sheetAllowedDetents: [0.85, 1.0],
          contentStyle: { backgroundColor: sheetBackground },
        }}
      />
      <Stack.Screen
        name="documents"
        options={{
          headerBackButtonDisplayMode: 'minimal',
          headerLargeTitle: false,
        }}
      />
      <Stack.Screen
        name="add-document"
        options={{
          presentation: sheetWithHeader,
          sheetGrabberVisible: true,
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: { backgroundColor: sheetBackground },
        }}
      />
      <Stack.Screen
        name="document"
        options={{
          headerBackButtonDisplayMode: 'minimal',
        }}
      />
      {/* The stay and its things to do are pages like the wallet: a native
          header, a sheet for each thing that is edited. */}
      <Stack.Screen
        name="accommodation"
        options={{
          headerBackButtonDisplayMode: 'minimal',
          headerLargeTitle: false,
        }}
      />
      <Stack.Screen
        name="stay-requirements"
        options={{
          presentation: sheetWithHeader,
          sheetGrabberVisible: true,
          sheetAllowedDetents: [0.85, 1.0],
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: { backgroundColor: sheetBackground },
        }}
      />
      <Stack.Screen
        name="stay-option"
        options={{
          presentation: 'formSheet',
          headerShown: false,
          sheetGrabberVisible: true,
          sheetAllowedDetents: [0.9, 1.0],
          contentStyle: { backgroundColor: sheetBackground },
        }}
      />
      <Stack.Screen
        name="stay-option-edit"
        options={{
          presentation: sheetWithHeader,
          sheetGrabberVisible: true,
          sheetAllowedDetents: [0.85, 1.0],
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: { backgroundColor: sheetBackground },
        }}
      />
      <Stack.Screen
        name="stay-booking"
        options={{
          presentation: sheetWithHeader,
          sheetGrabberVisible: true,
          sheetAllowedDetents: [0.85, 1.0],
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: { backgroundColor: sheetBackground },
        }}
      />
      <Stack.Screen
        name="activities"
        options={{
          title: t('nav.thingsToDo'),
          headerBackButtonDisplayMode: 'minimal',
          headerLargeTitle: false,
        }}
      />
      <Stack.Screen
        name="activity"
        options={{
          presentation: 'formSheet',
          headerShown: false,
          sheetGrabberVisible: true,
          sheetAllowedDetents: [0.9, 1.0],
          contentStyle: { backgroundColor: sheetBackground },
        }}
      />
      <Stack.Screen
        name="activity-add"
        options={{
          presentation: sheetWithHeader,
          sheetGrabberVisible: true,
          sheetAllowedDetents: [0.9, 1.0],
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: { backgroundColor: sheetBackground },
        }}
      />
      {/* Expenses, like the things to do: a page, a sheet to read one, a form. */}
      <Stack.Screen
        name="expenses"
        options={{
          title: t('nav.expenses'),
          headerBackButtonDisplayMode: 'minimal',
          headerLargeTitle: false,
        }}
      />
      <Stack.Screen
        name="expense"
        options={{
          presentation: 'formSheet',
          headerShown: false,
          sheetGrabberVisible: true,
          sheetAllowedDetents: [0.9, 1.0],
          contentStyle: { backgroundColor: sheetBackground },
        }}
      />
      <Stack.Screen
        name="expense-add"
        options={{
          presentation: sheetWithHeader,
          sheetGrabberVisible: true,
          sheetAllowedDetents: [1.0],
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: { backgroundColor: sheetBackground },
        }}
      />
      {/* The finished trips, all of them. */}
      <Stack.Screen
        name="album"
        options={{
          title: t('album.title'),
          headerBackButtonDisplayMode: 'minimal',
          headerLargeTitle: false,
        }}
      />
      <Stack.Screen
        name="guide"
        options={{
          headerBackButtonDisplayMode: 'minimal',
          headerLargeTitle: false,
        }}
      />
      <Stack.Screen
        name="guide-start"
        options={{
          presentation: sheetWithHeader,
          sheetGrabberVisible: true,
          sheetAllowedDetents: [0.85],
          contentStyle: { backgroundColor: sheetBackground },
        }}
      />
      <Stack.Screen
        name="journey-map"
        options={{
          presentation: sheetWithHeader,
          sheetGrabberVisible: true,
          sheetAllowedDetents: [0.92, 1.0],
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: { backgroundColor: sheetBackground },
        }}
      />
      <Stack.Screen
        name="create"
        options={{
          presentation: sheetWithHeader,
          title: t('nav.newTrip'),
          sheetGrabberVisible: true,
          sheetAllowedDetents: [0.34],
          contentStyle: { backgroundColor: sheetBackground },
        }}
      />
    </Stack>
  );
}
