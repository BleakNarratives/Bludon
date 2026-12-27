/**
 * What a browser, its driver or an installation needs from the computer: folders, the screen, the
 * language, and the way to the network. A page can take over a browser, so no key of the developer
 * is there, and no setting that opens a browser with their logins.
 */
const NEEDED = [
  /^(?:HOME|LANG|LANGUAGE|LC_\w+|LOGNAME|PATH|SHELL|TMPDIR|TZ|USER)$/u,
  // The screen and the sound of Linux.
  /^(?:DBUS_SESSION_BUS_ADDRESS|DISPLAY|WAYLAND_DISPLAY|XAUTHORITY|XDG_\w+)$/u,
  /^(?:ALL|HTTP|HTTPS|NO)_PROXY$/iu,
  /^(?:NODE_EXTRA_CA_CERTS|SSL_CERT_DIR|SSL_CERT_FILE)$/u,
  // Where Playwright keeps its browsers.
  /^PLAYWRIGHT_(?:BROWSERS_PATH|DOWNLOAD_HOST)$/u,
  // Windows writes these names in its own way.
  /^(?:APPDATA|COMSPEC|LOCALAPPDATA|PATHEXT|PROGRAMDATA|PROGRAMFILES(?:\(X86\))?|SYSTEMDRIVE|SYSTEMROOT|TEMP|TMP|USERPROFILE|WINDIR)$/iu,
];

export function pickVariables(): Record<string, string> {
  const picked: Record<string, string> = {};
  for (const [name, value] of Object.entries(Bun.env)) {
    if (value !== undefined && NEEDED.some((one) => one.test(name))) {
      picked[name] = value;
    }
  }
  return picked;
}
