import { freeTouches } from '../components/TouchRelease';
import { pageSettled } from './oneTap';

/** The `screenListeners` of every stack in the app. */
export const stackEvents = {
  transitionStart: freeTouches,
  transitionEnd: pageSettled,
};
