// Not validated for instant navigation, like the other admin pages: access may redirect to /login.
export const instant = false;

/** No modal on a direct load or refresh: the detail renders as a full page instead. */
export default function Default() {
  return null;
}
