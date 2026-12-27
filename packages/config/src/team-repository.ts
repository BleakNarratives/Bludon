import { z } from 'zod';

/** `git@github.com:acme/memory.git`, or the name of a computer in the settings of ssh. */
const SHORT_SSH = /^(?:[\w.-]+@)?[\w.-]+:(?!:)[^\s]+$/u;

/** Each way is encrypted or stays on this computer, and none holds a key. */
export const teamRepository = z.string().refine((address) => isSafe(address), {
  error:
    'Give the address of a git repository without a key in it: git@host:team/memory.git, ssh://…, https://… or a folder that starts with "/".',
});

function isSafe(address: string): boolean {
  if (address.startsWith('/')) {
    return true;
  }
  const url = URL.parse(address);
  if (address.includes('://') && url !== null) {
    const isWeb = url.protocol === 'https:' && url.username === '';
    return (isWeb || url.protocol === 'ssh:') && url.password === '';
  }
  return SHORT_SSH.test(address);
}
