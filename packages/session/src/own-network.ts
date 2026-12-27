import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

/** A name without a point, or with one of these ends, belongs to the network of the developer. */
const OWN_NAME = /^[^.]+$|\.(?:home|internal|lan|local|localhost)$/u;
const OWN_ADDRESSES = {
  ipv4: [
    '0.0.0.0/8',
    '10.0.0.0/8',
    '100.64.0.0/10',
    '127.0.0.0/8',
    '169.254.0.0/16',
    '172.16.0.0/12',
    '192.168.0.0/16',
  ],
  ipv6: ['::/127', '::ffff:0:0/96', 'fc00::/7', 'fe80::/10'],
} as const;

/** One form for each host: without the brackets of IPv6, and without the point that can end a name. */
export function normalizeHost(host: string): string {
  return host.toLowerCase().replaceAll(/^\[|\]$|\.+$/gu, '');
}

/**
 * Says if this host is the computer of the developer, or one that only their network reaches. A
 * public name can lead there too, so its addresses count.
 */
export async function isInOwnNetwork(host: string): Promise<boolean> {
  const name = normalizeHost(host);
  if (isIP(name) !== 0) {
    return isOwnAddress(name);
  }
  if (name === '' || OWN_NAME.test(name)) {
    return true;
  }
  const [found] = await Promise.allSettled([lookup(name, { all: true })]);
  // The browser cannot open a name without an address either.
  return found.status === 'fulfilled' && found.value.some((one) => isOwnAddress(one.address));
}

function isOwnAddress(address: string): boolean {
  const family = address.includes(':') ? 'ipv6' : 'ipv4';
  const list = new BlockList();
  for (const one of OWN_ADDRESSES[family]) {
    const [start = '', bits] = one.split('/');
    list.addSubnet(start, Number(bits), family);
  }
  return list.check(address, family);
}
