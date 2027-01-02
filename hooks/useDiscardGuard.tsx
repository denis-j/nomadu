import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, Platform } from 'react-native';
import { useNavigation } from 'expo-router';
import { useNavigationState, usePreventRemove, useRoute } from '@react-navigation/native';
import { useTranslation } from '../contexts/LanguageContext';

/**
 * What a person does to leave: swipe, back, close. Anything else (the paywall,
 * sign-out, a page that takes the sheet's place) goes through unasked.
 */
const LEAVING = ['GO_BACK', 'POP', 'POP_TO_TOP'];

interface Options {
  /** Said instead of "Discard changes?". */
  text?: { title: string; body: string; keep: string; discard: string };
  /** A `formSheet` on Android too, not a page there (see `sheetWithHeader`). */
  androidSheet?: boolean;
  /** A save is running: "will be lost" would be untrue, so the sheet closes and the save finishes. */
  saving?: boolean;
  /** The step before reports its own input: what it handed on may be the app's suggestion. */
  ownInputOnly?: boolean;
}

/** Set by `SheetStack`: a form in there sits in a `formSheet`, on Android too. */
export const InnerSheet = createContext(false);

function useAskFirst(changed: boolean, { text, androidSheet }: Options = {}) {
  const { t } = useTranslation();
  const inner = useContext(InnerSheet);
  const navigation = useNavigation();
  const left = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  usePreventRemove(changed, ({ data: { action } }) => {
    const leave = () => {
      left.current = true;
      // An action without a source would get this screen as its source, and the
      // root stack ignores one it does not know: the paywall never came.
      navigation.dispatch({ source: undefined, ...action });
    };
    // Android has already slid its sheet away when it reports the swipe;
    // held back here, it would stay open but out of sight.
    const alreadyGone = Platform.OS === 'android' && (!!androidSheet || inner) && action.type === 'POP';
    if (left.current || !LEAVING.includes(action.type) || alreadyGone) {
      leave();
      return;
    }
    // Pressed once it was saved or left after all, discard has nothing to do.
    Alert.alert(text?.title ?? t('common.discardTitle'), text?.body ?? t('common.discardBody'), [
      { text: text?.keep ?? t('common.keepEditing'), style: 'cancel' },
      { text: text?.discard ?? t('common.discard'), style: 'destructive', onPress: () => { if (!left.current) leave(); } },
    ]);
  });

  return useCallback(() => {
    left.current = true;
    // Swiped away while it was saving: going back now would close the page below.
    if (mounted.current) navigation.dispatch({ type: 'GO_BACK' });
  }, [navigation]);
}

/** Whether `values` differ from what the form opened with. Not `ready`: the prefill is still being read. */
export function useChanged(values: unknown[], ready = true): boolean {
  const now = JSON.stringify(values, (_, v: unknown) => (typeof v === 'string' ? v.trim() : v));
  const [opened, setOpened] = useState<string | null>(null);
  if (ready && opened === null) setOpened(now);
  return opened !== null && now !== opened;
}

const Steps = createContext<{ report: (id: string, input: boolean) => void; setSaving: (saving: boolean) => void; close: () => void } | null>(null);

/** Whether a step was handed something the sheet was not opened with: an answer from a step before. */
function answeredBefore(opened: object | undefined, handed: object | undefined): boolean {
  const start = new Map(Object.entries(opened ?? {}));
  return Object.entries(handed ?? {}).some(([key, value]) => value !== undefined && value !== start.get(key));
}

/**
 * Asks before a form with unsaved input closes. Returns what closes it
 * unasked, for after saving. Inside a `StepsGuard` the whole sheet is held
 * instead of the one step, so going back a step stays free.
 */
export function useDiscardGuard(changed: boolean, options?: Options): () => void {
  const steps = useContext(Steps);
  const id = useId();
  const route = useRoute();
  const first = useNavigationState((s) => s.routes[0]);
  const saving = !!options?.saving;
  const input = changed || (!!steps && !options?.ownInputOnly && answeredBefore(first.params, route.params));
  const close = useAskFirst(!steps && changed && !saving, options);

  useEffect(() => {
    if (!steps) return;
    steps.report(id, input);
    return () => steps.report(id, false);
  }, [steps, id, input]);
  useEffect(() => {
    if (!steps || !saving) return;
    steps.setSaving(true);
    return () => steps.setSaving(false);
  }, [steps, saving]);

  return steps ? steps.close : close;
}

/** Around the stack of a sheet that asks in steps: one question for all of them. */
export function StepsGuard({ children }: { children: ReactNode }) {
  const [withInput, setWithInput] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const close = useAskFirst(withInput.length > 0 && !saving, { androidSheet: true });
  const report = useCallback((id: string, input: boolean) => {
    setWithInput((prev) => (prev.includes(id) === input ? prev : input ? [...prev, id] : prev.filter((x) => x !== id)));
  }, []);
  const value = useMemo(() => ({ report, setSaving, close }), [report, close]);
  return <Steps.Provider value={value}>{children}</Steps.Provider>;
}
