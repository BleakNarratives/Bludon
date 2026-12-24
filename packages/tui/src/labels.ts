import type { OpenPort, Place } from './backend.ts';
import type { Facts } from './facts.ts';
import type { Label } from './status.ts';

const FULL_PERCENT = 100;

/** No logos of companies, because those need a special font. */
const ICONS = { branch: '⎇', folder: '▢', model: '◆', ports: '⇄', sandbox: '▣' } as const;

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
    { icon: ICONS.model, role: 'info', text: model },
    ...(branch === undefined ? [] : [{ icon: ICONS.branch, role: 'ok', text: branch } as const]),
    createLimit('context', contextPercent, 'works'),
    ...(sessionPercent === undefined ? [] : [createLimit('session', sessionPercent)]),
    ...(weekPercent === undefined ? [] : [createLimit('week', weekPercent)]),
  ];
}

/** The second line: the sandbox and what its machine has. Without one, the developer must see that. */
export function createMachineLabels({ place, sandbox }: Standing): readonly Label[] {
  if (sandbox === null) {
    return [{ icon: ICONS.folder, role: 'ink', text: 'your folder, no sandbox' }];
  }
  const { cpuPercent, memory, ports = [] } = place?.sandbox?.machine ?? {};
  return [
    { icon: ICONS.sandbox, role: 'accent', text: sandbox.replace(':', ' · ') },
    ...(cpuPercent === undefined ? [] : [createLimit('cpu', cpuPercent)]),
    ...(memory === undefined
      ? []
      : [createLimit('memory', (1 - memory.free / memory.total) * FULL_PERCENT)]),
    ...createPorts(ports),
  ];
}

/** One port has a name. Of more, only the number fits, and `/ports` shows them. */
function createPorts(ports: readonly OpenPort[]): readonly Label[] {
  const [first] = ports;
  if (first === undefined) {
    return [];
  }
  const text = ports.length === 1 ? namePort(first) : `${ports.length} ports`;
  return [{ command: 'ports', icon: ICONS.ports, role: 'ok', text }];
}

/** Says it when the port has another number on this computer. */
export function namePort({ localPort, port }: OpenPort): string {
  return localPort === undefined || localPort === port ? `:${port}` : `:${port}→${localPort}`;
}

function createLimit(name: string, percent: number, role: 'ink' | 'works' = 'ink'): Label {
  return { percent, role, text: `${name} ${Math.round(percent)}%` };
}
