import { useEffect } from 'react';
import { router, useNavigationContainerRef } from 'expo-router';

/**
 * One tap opens one page.
 *
 * `router.push` puts a page on top however often it is called, so two quick
 * taps on a card opened it twice. From a push until the new page has arrived,
 * further pushes are ignored; going back has a short lock of its own, so that
 * a double tap leaves one page and not two. Scrolling, changing the tab, and
 * going back from a page that is still opening stay free.
 *
 * It sits on the router itself, so it holds for every page and sheet, also the
 * ones still to come. `replace` is left alone: sign-in and the paywall use it.
 */

type Navigation = ReturnType<typeof useNavigationContainerRef>;
type State = ReturnType<Navigation['getRootState']>;

let navigation: Navigation | null = null;

/** Once in the root layout: lets the lock see which pages there are. */
export function useOneTap() {
  const ref = useNavigationContainerRef();
  useEffect(() => { navigation = ref; }, [ref]);
}

/** The keys of all pages there are, in every stack. */
function pages(): Set<string> {
  const keys = new Set<string>();
  const collect = (state: State | undefined) => {
    for (const route of state?.routes ?? []) {
      keys.add(route.key);
      collect(route.state as State | undefined);
    }
  };
  if (navigation?.isReady()) collect(navigation.getRootState());
  return keys;
}

const WAIT = 1500;
/** A page that is there but never reports its arrival must not block for good. */
const MAX_WAITS = 4;

const { push, back } = router;

/** The pages from before the push that is still under way. */
let before: Set<string> | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

function release() {
  clearTimeout(timer);
  before = null;
}

/** No page has reported: a slow one is waited for, else (a push to the tab that is open already) the lock goes. */
function check(waits: number) {
  const known = before;
  const onItsWay = !!known && [...pages()].some((key) => !known.has(key));
  if (onItsWay && waits < MAX_WAITS) timer = setTimeout(check, WAIT, waits + 1);
  else release();
}

router.push = (...args) => {
  if (before) return;
  before = pages();
  timer = setTimeout(check, WAIT, 1);
  push(...args);
};

let leaving = false;
router.back = () => {
  if (leaving) return;
  leaving = true;
  // Nothing reports that a sheet is gone, so this one goes by time.
  setTimeout(() => { leaving = false; }, 400);
  back();
};

/**
 * For the `transitionEnd` of every stack: a page has arrived. Only the one just
 * opened counts. A page that loads for long reports late, and would else let a
 * second tap through on the sheet opened from it.
 */
export function pageSettled({ target, data }: { target?: string; data: { closing: boolean } }) {
  if (data.closing || (target && before?.has(target))) return;
  release();
}
