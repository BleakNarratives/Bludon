import type { OpenPort, Place } from './backend.ts';
import type { Facts } from './facts.ts';
import type { Label } from './status.ts';

const FULL_PERCENT = 100;
/** More ports do not fit. `/sandbox` shows all of them. */
const MAX_PORTS = 4;

/** What the lines under the message box are about. */
export interface Standing {
  readonly model: string;
  readonly branch: string | undefined;
  readonly facts: Facts;
  /** The provider. Null when the session works in the folder of the developer. */
  readonly sandbox: string | null;
  /** Missing until the machine has answered. */
  readonly place: Place | undefined;
}

/** The first line: the model, the branch and what the session used. */
export function createSessionLabels({ branch, facts, model }: Standing): readonly Label[] {
  const { contextPercent = 0, sessionPercent, weekPercent } = facts;
  return [
    { role: 'info', text: model },
    ...(branch === undefined ? [] : [{ role: 'ok', text: branch } as const]),
    createLimit('context', contextPercent, 'works'),
    ...(sessionPercent === undefined ? [] : [createLimit('session', sessionPercent)]),
    ...(weekPercent === undefined ? [] : [createLimit('week', weekPercent)]),
  ];
}

/** The second line: the sandbox and what its machine has. Without one, the developer must see that. */
export function createMachineLabels({ place, sandbox }: Standing): readonly Label[] {
  if (sandbox === null) {
    return [{ role: 'ink', text: 'your folder, no sandbox' }];
  }
  const { cpuPercent, memory, ports = [] } = place?.sandbox?.machine ?? {};
  const shown = ports.slice(0, MAX_PORTS).map((one) => namePort(one));
  const rest = ports.length - shown.length;
  return [
    { role: 'accent', text: sandbox.replace(':', ' · ') },
    ...(cpuPercent === undefined ? [] : [createLimit('cpu', cpuPercent)]),
    ...(memory === undefined
      ? []
      : [createLimit('memory', (1 - memory.free / memory.total) * FULL_PERCENT)]),
    ...(shown.length === 0
      ? []
      : [{ role: 'ok', text: [...shown, ...(rest > 0 ? [`+${rest}`] : [])].join(' ') } as const]),
  ];
}

/** Says it when the port has another number on this computer. */
export function namePort({ localPort, port }: OpenPort): string {
  return localPort === undefined || localPort === port ? `:${port}` : `:${port}→${localPort}`;
}

function createLimit(name: string, percent: number, role: 'ink' | 'works' = 'ink'): Label {
  return { percent, role, text: `${name} ${Math.round(percent)}%` };
}
