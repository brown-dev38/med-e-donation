/**
 * Starts a file download from a click handler. Never call it from an Effect: Next.js keeps visited
 * pages mounted (hidden with <Activity>) and re-runs their Effects when they show again, which would
 * download the same file again every time staff come back to the page.
 */
export function triggerDownload(href: string) {
  const link = document.createElement("a");
  link.href = href;
  link.download = "";
  document.body.append(link);
  link.click();
  link.remove();
}
