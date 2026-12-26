import type { Sandbox } from '@udon/provider-api';

/** A server that waits for connections. */
export interface OpenPort {
  readonly port: number;
  /** Missing when the machine does not say it. */
  readonly program?: string;
  /** Where it is on this computer. Missing until the developer opens it. */
  readonly localPort?: number;
}

/** How much there is, and how much of it is free. In bytes. */
export interface Space {
  readonly free: number;
  readonly total: number;
}

/** What a sandbox runs on. A part is missing when the machine does not say it. */
export interface Machine {
  readonly system?: string;
  readonly cpus?: number;
  /** How busy all cores together are, from 0 to 100. */
  readonly cpuPercent?: number;
  readonly memory?: Space;
  readonly disk?: Space;
  readonly ports: readonly OpenPort[];
}

const KILOBYTE = 1024;
const HEX = 16;
const FULL = 100;
const TIMEOUT_SECONDS = 10;

/**
 * Asks the machine itself, so a sandbox provider needs no code for this. A package such as
 * `systeminformation` sees only the computer that it runs on. Each line is `<name>=<value>`.
 * A container also has limits of its own, and those are what the work gets.
 */
const QUESTIONS = String.raw`
PATH="$PATH:/usr/sbin:/sbin"
say() { [ -n "$2" ] && echo "$1=$2"; }
say folder "$(pwd -P)"
if [ -r /proc/meminfo ]; then
  say system "$(. /etc/os-release 2>/dev/null; echo "$PRETTY_NAME" "$(uname -m)")"
  say cpus "$(nproc)"
  say cpuLimit "$(awk '$1 != "max" { print $1 / $2 }' /sys/fs/cgroup/cpu.max 2>/dev/null)"
  say memoryTotal "$(awk '/^MemTotal:/ { print $2 }' /proc/meminfo)"
  say memoryFree "$(awk '/^MemAvailable:/ { print $2 }' /proc/meminfo)"
  say memoryLimit "$(awk '$1 != "max" { print $1 / 1024 }' /sys/fs/cgroup/memory.max 2>/dev/null)"
  say memoryUsed "$(awk '{ print $1 / 1024 }' /sys/fs/cgroup/memory.current 2>/dev/null)"
else
  say system "$(sw_vers -productName) $(sw_vers -productVersion) $(uname -m)"
  say cpus "$(sysctl -n hw.ncpu)"
  # "top" needs many seconds for this on a busy computer, and makes it busier. The first line counts
  # from the start of the computer.
  say cpuUse "$(iostat -n 0 -c 2 -w 1 | awk -v cpus="$(sysctl -n hw.ncpu)" '
    END { print (100 - $3) / 100 * cpus }')"
  total=$(($(sysctl -n hw.memsize) / 1024))
  say memoryTotal "$total"
  say memoryFree "$(memory_pressure -Q | awk -v total="$total" '/free percentage/ { print total * $NF / 100 }')"
fi
if [ -r /proc/uptime ]; then
  # The time that all programs used until now, in seconds. A container counts only its own.
  used() {
    awk '$1 == "usage_usec" { print $2 / 1000000; found = 1 } END { exit !found }' \
      /sys/fs/cgroup/cpu.stat 2>/dev/null ||
      awk -v tick="$(getconf CLK_TCK || echo 100)" '$1 == "cpu" { print ($2 + $3 + $4 + $7 + $8) / tick }' /proc/stat
  }
  now() { cut -d ' ' -f 1 /proc/uptime; }
  before="$(used) $(now)"
  sleep 0.3
  say cpuUse "$(echo "$before $(used) $(now)" | awk '$4 > $2 { print ($3 - $1) / ($4 - $2) }')"
fi
df -Pk . | awk 'NR == 2 { print "diskTotal=" $2; print "diskFree=" $4 }'
if command -v lsof >/dev/null; then
  ports=$(lsof -nP -iTCP -sTCP:LISTEN -Fpcn 2>/dev/null | awk '
    /^p/ { id = substr($0, 2) }
    /^c/ { name = substr($0, 2) }
    # The company of the machine has servers of its own at such an address, and nobody needs them.
    /^n169\.254\./ { next }
    /^n/ { sub(/.*:/, ""); print "port=" $0 " " id " " name }')
  echo "$ports"
  ids=$(echo "$ports" | awk '{ print $2 }' | sort -u | paste -sd , -)
  [ -n "$ids" ] && lsof -a -d cwd -p "$ids" -Fpn 2>/dev/null | awk '
    /^p/ { id = substr($0, 2) }
    /^n/ { print "home=" id " " substr($0, 2) }'
else
  cat /proc/net/tcp /proc/net/tcp6 2>/dev/null |
    awk '$4 == "0A" && $2 !~ /^....FEA9:/ { sub(/.*:/, "", $2); print "hexPort=" $2 }'
fi
exit 0
`;

export async function readMachine(sandbox: Sandbox): Promise<Machine> {
  const chunks: Buffer[] = [];
  const asked = sandbox.run({
    command: QUESTIONS,
    cwd: sandbox.folder,
    env: {},
    onOutput: (chunk) => {
      chunks.push(chunk);
    },
    onReady: () => {
      // It ends in a moment, so nobody has to find it after a restart.
    },
    timeoutSeconds: TIMEOUT_SECONDS,
  });
  try {
    await asked;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('timeout:')) {
      throw new Error(
        `The machine did not answer in ${TIMEOUT_SECONDS} seconds. It can be too busy. Try again in a moment.`,
        { cause: error },
      );
    }
    throw error;
  }
  return parseMachine(Buffer.concat(chunks).toString(), sandbox.isOnSharedMachine);
}

function parseMachine(output: string, isShared: boolean): Machine {
  const answers = readAnswers(output);
  const readNumber = (name: string): number | undefined => {
    const value = Number(answers.get(name)?.[0] ?? Number.NaN);
    return Number.isFinite(value) ? value : undefined;
  };
  const system = answers.get('system')?.[0]?.trim();
  const cpus = readNumber('cpuLimit') ?? readNumber('cpus');
  const cpuUse = readNumber('cpuUse');
  const memory = readMemory(readNumber);
  const disk = toSpace(readNumber('diskTotal'), readNumber('diskFree'));
  return {
    ...(system !== undefined && { system }),
    ...(cpus !== undefined && { cpus }),
    ...(cpus !== undefined &&
      cpuUse !== undefined && { cpuPercent: Math.min(FULL, (cpuUse / cpus) * FULL) }),
    ...(memory !== undefined && { memory }),
    ...(disk !== undefined && { disk }),
    ports: readPorts(answers, isShared),
  };
}

function readAnswers(output: string): ReadonlyMap<string, readonly string[]> {
  const answers = new Map<string, string[]>();
  for (const line of output.split('\n')) {
    const end = line.indexOf('=');
    if (end !== -1) {
      const name = line.slice(0, end);
      answers.set(name, [...(answers.get(name) ?? []), line.slice(end + 1)]);
    }
  }
  return answers;
}

function readMemory(readNumber: (name: string) => number | undefined): Space | undefined {
  const [total, limit] = [readNumber('memoryTotal'), readNumber('memoryLimit')];
  const used = readNumber('memoryUsed');
  return limit !== undefined && used !== undefined && limit < (total ?? Infinity)
    ? toSpace(limit, limit - used)
    : toSpace(total, readNumber('memoryFree'));
}

function toSpace(total: number | undefined, free: number | undefined): Space | undefined {
  return total === undefined || free === undefined
    ? undefined
    : { free: free * KILOBYTE, total: total * KILOBYTE };
}

/** On a shared machine, only the programs that run in the sandbox count. */
function readPorts(
  answers: ReadonlyMap<string, readonly string[]>,
  isShared: boolean,
): readonly OpenPort[] {
  const root = answers.get('folder')?.[0] ?? '';
  const homes = new Map(
    (answers.get('home') ?? []).map((line) => {
      const [id = '', ...folder] = line.split(' ');
      return [id, folder.join(' ')];
    }),
  );
  const named = (answers.get('port') ?? []).flatMap((line) => {
    const [port = '', id = '', ...program] = line.split(' ');
    const isOurs = !isShared || `${homes.get(id) ?? ''}/`.startsWith(`${root}/`);
    return isOurs ? [{ port: Number(port), program: program.join(' ') }] : [];
  });
  const plain = isShared
    ? []
    : (answers.get('hexPort') ?? []).map((port) => ({ port: Number.parseInt(port, HEX) }));
  // A server can wait at more than one address.
  const ports = new Map([...named, ...plain].map((one) => [one.port, one]));
  return [...ports.values()].toSorted((left, right) => left.port - right.port);
}
