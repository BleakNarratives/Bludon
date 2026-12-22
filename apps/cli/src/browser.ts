import open from 'open';

/** The address is on the screen too, so a computer without a browser is no problem. */
export async function openBrowser(url: string): Promise<void> {
  try {
    const browser = await open(url);
    browser.on('error', () => {
      // The same: the address is on the screen.
    });
  } catch {
    // The same: the address is on the screen.
  }
}
