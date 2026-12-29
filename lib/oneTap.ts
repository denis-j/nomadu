import { router } from 'expo-router';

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
function lock(giveUpMs: number) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const open = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  /** False while an earlier tap is still at it. */
  const take = () => {
    if (timer) return false;
    timer = setTimeout(open, giveUpMs);
    return true;
  };
  return { take, open };
}

// The time only counts when no page arrives: after a push to the tab that is
// open already, or once a sheet is gone, which nothing reports.
const opening = lock(1500);
const leaving = lock(400);

const { push, back } = router;
router.push = (...args) => {
  if (opening.take()) push(...args);
};
router.back = () => {
  if (leaving.take()) back();
};

/** For the `transitionEnd` of every stack: a page has arrived. */
export function pageSettled({ data }: { data: { closing: boolean } }) {
  if (data.closing) return;
  opening.open();
  leaving.open();
}
