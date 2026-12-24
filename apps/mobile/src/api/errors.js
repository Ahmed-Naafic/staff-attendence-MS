import { t } from '../i18n/index.js';
/*
 * What the app tells the staff member about a failed request. Server messages for refusals (4xx)
 * are written for end users and are shown as sent; anything else gets a plain message. Stack
 * traces and raw responses are never shown.
 */

export function userMessage(error) {
  if (!error) return t('Something went wrong. Try again.');
  switch (error.kind) {
    case 'config':
      return error.message;
    case 'network':
      return t('No connection to the Kormeer platform server. Check your internet connection and try again.');
    case 'timeout':
      return t('The server took too long to answer. Try again.');
    case 'invalid_response':
      return t('The server sent an answer the app could not read. Try again later.');
    case 'http':
      if (error.status >= 500) return t('Something went wrong on the server. Try again in a moment.');
      // A failed sign-in has its own message; any other 401 means the session ended.
      if (error.status === 401) return error.message && error.message !== 'Sign in to continue.' ? error.message : t('Your session has ended. Sign in again.');
      return error.message || t('The request was refused.');
    default:
      return t('Something went wrong. Try again.');
  }
}

/** Short titles for refused attendance events (codes from the attendance API). */
const REFUSAL_TITLES = {
  CLOCK_SKEW: t('Check your phone’s clock'),
  EVENT_TOO_OLD: t('Too late to upload'),
  EVENT_IN_FUTURE: t('Event time is not valid'),
  NO_SHIFT: t('No shift today'),
  OUTSIDE_SHIFT_WINDOW: t('Check-in is not open'),
  NO_OPEN_CHECK_IN: t('No check-in to close'),
  CHECK_OUT_DISABLED: t('Check-out is not used'),
  BRANCH_SUSPENDED: t('Branch suspended'),
  LOCATION_REFUSED: t('Location not accepted'),
  ALREADY_CHECKED_IN: t('Already checked in'),
  ALREADY_CHECKED_OUT: t('Already checked out'),
  IDEMPOTENCY_CONFLICT: t('Event not accepted'),
  VALIDATION_ERROR: t('Event not accepted'),
};

export const refusalTitle = (code) => REFUSAL_TITLES[code] ?? t('Not accepted');
