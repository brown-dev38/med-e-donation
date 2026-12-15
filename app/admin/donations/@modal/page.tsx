// Not validated for instant navigation, like the other admin pages: access may redirect to /login.
export const instant = false;

/** Navigating back to the list (close button, browser back, or after a delete) closes the modal. */
export default function NoModal() {
  return null;
}
