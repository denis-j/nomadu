import { freeTouches } from '../components/TouchRelease';
import { pageMoves, pageSettled } from './oneTap';

/** The `screenListeners` of every stack in the app. */
export const stackEvents = {
  transitionStart: (event: Parameters<typeof pageMoves>[0]) => {
    freeTouches();
    pageMoves(event);
  },
  transitionEnd: pageSettled,
};
