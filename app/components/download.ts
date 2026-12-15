/**
 * Downloads a file from a click handler and returns its response headers. Fetched first, so a server
 * error is reported (throws) instead of being saved as a file that cannot be opened.
 * Never call it from an Effect: Next.js keeps visited pages mounted (hidden with <Activity>) and re-runs
 * their Effects when they show again, which would download the same file again.
 */
export async function downloadFile(href: string) {
  const response = await fetch(href);
  // An expired session redirects to the login page, which is HTML with status 200.
  const name = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "")?.[1];
  if (!response.ok || !name) throw new Error(`Download failed (${response.status})`);
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return response.headers;
}
