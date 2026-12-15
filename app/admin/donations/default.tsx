// Not validated for instant navigation, like the other admin pages: access may redirect to /login.
export const instant = false;

/**
 * Fallback for the implicit `children` slot. When a detail link is intercepted into @modal, Next.js
 * keeps the list that is already on screen; without this file it answers that navigation with a 404.
 */
export default function Default() {
  return null;
}
