/** Where a server is, as the developer writes it: `me@server`, `me@server:folder` or an `ssh://` address. */
export interface ServerPlace {
  /** What `ssh` gets. */
  readonly address: string;
  /** Empty for the home folder there. */
  readonly folder: string;
}

/**
 * A network that broke says nothing, so SSH asks after some seconds. Nothing of this computer goes
 * to the server: no agent with keys, no window and no port.
 */
const OPTIONS = [
  '-T',
  '-oServerAliveInterval=5',
  '-oServerAliveCountMax=3',
  '-oConnectTimeout=15',
  '-oForwardAgent=no',
  '-oForwardX11=no',
  '-oClearAllForwardings=yes',
  '-oPermitLocalCommand=no',
  '-oRemoteCommand=none',
];
/** SSH gives a command a short PATH, and the installer uses the first of these folders. */
const COMMAND = `sh -c 'PATH="$HOME/.local/bin:$HOME/.bun/bin:$PATH" exec udon door'`;

export function readPlace(text: string): ServerPlace {
  const { address = '', folder = '' } =
    /^(?<address>ssh:\/\/[^/]+)(?:\/(?<folder>.*))?$/u.exec(text)?.groups ??
    /^(?<address>[^:]+)(?::(?<folder>.*))?$/u.exec(text)?.groups ??
    {};
  // SSH would read it as an option.
  if (address === '' || address.startsWith('-') || /[\s\p{C}]/u.test(address)) {
    throw new Error(`"${text}" is no server. Write it as me@server or me@server:folder.`);
  }
  return { address, folder };
}

/** `isAgain` is for a connection that broke. A question of SSH would then stand in the middle of the screen. */
export function nameSsh({ address }: ServerPlace, isAgain: boolean): readonly string[] {
  return ['ssh', ...OPTIONS, ...(isAgain ? ['-oBatchMode=yes'] : []), '--', address, COMMAND];
}
