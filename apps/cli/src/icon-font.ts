import { readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

/** These terminals bring the symbols of a Nerd Font with them. */
const TERMINALS = /ghostty|kitty|wezterm/iu;
/** The older names end in "NF", for example `HackNF-Regular.ttf`. */
const FONT = /[Nn]erd ?[Ff]ont|NF[MP]?-/u;

/**
 * Whether the icons of a Nerd Font show. No terminal says which font it has, and most of them take a
 * missing symbol from another installed font, so an installed one is enough.
 */
export async function hasIconFont(): Promise<boolean> {
  const { SSH_CONNECTION, TERM = '', TERM_PROGRAM = '' } = Bun.env;
  if (TERMINALS.test(`${TERM} ${TERM_PROGRAM}`)) {
    return true;
  }
  // The terminal is on another computer, and so are its fonts.
  if (SSH_CONNECTION !== undefined) {
    return false;
  }
  const found = await Promise.all(listFolders().map(async (folder) => hasFont(folder)));
  return found.includes(true);
}

function listFolders(): readonly string[] {
  const home = homedir();
  switch (process.platform) {
    case 'darwin': {
      return [path.join(home, 'Library/Fonts'), '/Library/Fonts'];
    }
    case 'win32': {
      return [
        path.join(home, 'AppData/Local/Microsoft/Windows/Fonts'),
        path.join(Bun.env['WINDIR'] ?? 'C:/Windows', 'Fonts'),
      ];
    }
    default: {
      return [
        path.join(home, '.local/share/fonts'),
        path.join(home, '.fonts'),
        '/usr/local/share/fonts',
        '/usr/share/fonts',
      ];
    }
  }
}

async function hasFont(folder: string): Promise<boolean> {
  try {
    const files = await readdir(folder, { recursive: true });
    return files.some((file) => FONT.test(path.basename(file)));
  } catch {
    // This computer does not have that folder.
    return false;
  }
}
