import { networkInterfaces } from 'node:os';

import { isThere, must } from './engines.ts';
import type { Engine } from './engines.ts';

/**
 * Refuses each private address and each address of this computer. The internet stays open, and so
 * does port 53 of the name server. The arguments are the addresses of this computer.
 * It keeps the name servers from the first start, when no command of the agent has run.
 * The image has no `ip` program, so this asks the kernel itself (rtnetlink).
 */
const CLOSE = `
import errno, ipaddress, os, socket, struct, sys
NEW_ROUTE, DELETE_ROUTE, NEW_RULE = 24, 25, 32
MAIN, DNS = 254, 53
PRIVATE = [ipaddress.ip_network(net) for net in ("10.0.0.0/8", "100.64.0.0/10", "169.254.0.0/16",
    "172.16.0.0/12", "192.168.0.0/16", "198.18.0.0/15")]
kernel = socket.socket(socket.AF_NETLINK, socket.SOCK_RAW, socket.NETLINK_ROUTE)

def attribute(kind, value):
    return struct.pack("=HH", len(value) + 4, kind) + value + bytes(-len(value) % 4)

def ask(what, head, attributes):
    body = head + b"".join(attribute(*one) for one in attributes)
    flags = 0x5 if what == DELETE_ROUTE else 0x605
    kernel.send(struct.pack("=IHHII", len(body) + 16, what, flags, 1, 0) + body)
    code = -struct.unpack_from("=i", kernel.recv(65536), 16)[0]
    if code not in (0, errno.EEXIST):
        raise OSError(code, os.strerror(code))

def route(what, net, table, scope, kind, attributes=(), flags=0):
    owner = 0 if what == DELETE_ROUTE else 4
    head = struct.pack("=8BI", socket.AF_INET, net.prefixlen, 0, 0, table, owner, scope, kind, flags)
    ask(what, head, [(1, net.network_address.packed), *attributes])

def refuse(net):
    route(NEW_ROUTE, net, MAIN, 0, 8)

def read(text):
    return ipaddress.ip_address(struct.pack("=I", int(text, 16)))

# The rules are for IPv4. The container starts without IPv6, and this makes sure of it.
if os.path.exists("/proc/net/if_inet6") and any(
        line.split()[5] != "lo" for line in open("/proc/net/if_inet6")):
    raise SystemExit("The container has an IPv6 address, so the computer is not closed to it.")

if not os.path.exists("/servers"):
    found = [line.split()[1] for line in open("/etc/resolv.conf") if line.startswith("nameserver")]
    with open("/servers.new", "w") as file:
        file.write("\\n".join(found))
    os.rename("/servers.new", "/servers")
servers = [ipaddress.ip_address(line.strip()) for line in open("/servers") if line.strip()]

rows = [line.split() for line in open("/proc/net/route").readlines()[1:]]
rows = [row for row in rows if not int(row[3], 16) & 0x200]
near = [(row[0], ipaddress.ip_network(f"{read(row[1])}/{read(row[7])}")) for row in rows if row[7] != "00000000"]
away = next(((row[0], read(row[2])) for row in rows if row[7] == "00000000"), None)
if away is None:
    raise SystemExit("The container has no way to the internet.")

for server in servers:
    if server.version == 4 and any(server in net for net in PRIVATE):
        device = struct.pack("=I", socket.if_nametoindex(away[0]))
        net, table = ipaddress.ip_network(server), 100
        if any(server in one for _, one in near) or server == away[1]:
            route(NEW_ROUTE, net, table, 253, 1, [(4, device)])
        else:
            route(NEW_ROUTE, net, table, 0, 1, [(4, device), (5, away[1].packed)], 4)
        for protocol in (socket.IPPROTO_UDP, socket.IPPROTO_TCP):
            ask(NEW_RULE, struct.pack("=8BI", socket.AF_INET, 32, 0, 0, table, 0, 0, 1, 0), [
                (1, server.packed), (6, struct.pack("=I", 100 + protocol)),
                (22, bytes([protocol])), (24, struct.pack("=HH", DNS, DNS))])
for net in [*PRIVATE, *(ipaddress.ip_network(ip) for ip in sys.argv[1:])]:
    refuse(net)
for _, net in near:
    route(DELETE_ROUTE, net, MAIN, 255, 0)
`;

/** Only this container may change the network. No command of the agent ever runs in it. */
const LIMITS = [
  '--cap-drop',
  'ALL',
  '--cap-add',
  'NET_ADMIN',
  '--security-opt',
  'no-new-privileges',
  '--sysctl',
  'net.ipv6.conf.default.disable_ipv6=1',
] as const;

/** The sandbox gets the network of the other container, and no right to send raw packets. */
export function joinNetwork(sandbox: string): readonly string[] {
  return ['--network', `container:${nameOf(sandbox)}`, '--cap-drop', 'NET_RAW'];
}

/**
 * Starts a second container that owns the network of the sandbox, and closes the computer to it.
 * The sandbox starts after that. The agent can change every program in the sandbox, so rules that
 * come later would come too late.
 */
export async function createNetwork(engine: Engine, sandbox: string, image: string): Promise<void> {
  const name = nameOf(sandbox);
  await must(engine, [
    'run',
    '--detach',
    '--init',
    '--name',
    name,
    ...LIMITS,
    '--entrypoint',
    'sleep',
    image,
    'infinity',
  ]);
  await close(engine, name);
}

/** The rules are gone after a stop. Gives false when the network itself is gone. */
export async function wakeNetwork(engine: Engine, sandbox: string): Promise<boolean> {
  const name = nameOf(sandbox);
  if (!(await isThere(engine, name))) {
    return false;
  }
  await must(engine, ['start', name]);
  await close(engine, name);
  return true;
}

export function nameOf(sandbox: string): string {
  return `${sandbox}-network`;
}

async function close(engine: Engine, name: string): Promise<void> {
  const own = Object.values(networkInterfaces())
    .flatMap((addresses) => addresses ?? [])
    .filter(({ family, internal }) => family === 'IPv4' && !internal)
    .map(({ address }) => address);
  await must(engine, ['exec', name, 'python3', '-c', CLOSE, ...own]);
}
