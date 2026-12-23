import { ask, explain } from './engines.ts';
import type { Engine } from './engines.ts';

/**
 * Refuses each private address, so the computer, its network and other containers are closed.
 * The internet stays open, and so does the name server of the container.
 * The image has no `ip` program, so this asks the kernel itself (`SIOCADDRT`, `SIOCDELRT`).
 */
const CLOSE = `
import ctypes, fcntl, ipaddress, socket, struct
ADD, DELETE, UP, VIA, HOST, REFUSE = 0x890B, 0x890C, 1, 2, 4, 0x200
PRIVATE = ["10.0.0.0/8", "100.64.0.0/10", "169.254.0.0/16", "172.16.0.0/12", "192.168.0.0/16", "198.18.0.0/15"]
kernel = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)

def address(ip):
    return struct.pack("=HH4s8x", socket.AF_INET, 0, ipaddress.ip_address(ip).packed)

def change(what, net, flags, gateway="0.0.0.0", device=None):
    name = ctypes.create_string_buffer(device.encode()) if device else None
    fcntl.ioctl(kernel, what, struct.pack("@Q16s16s16sHhQPhPQQH6x", 0, address(net.network_address),
        address(gateway), address(net.netmask), flags | UP, 0, 0, 0, 0,
        ctypes.addressof(name) if name else 0, 0, 0, 0))

def read(text):
    return ipaddress.ip_address(struct.pack("=I", int(text, 16)))

rows = [line.split() for line in open("/proc/net/route").readlines()[1:]]
# The last rule is there only when all are, for example when the container already runs.
last = ipaddress.ip_network(PRIVATE[-1])
if any(read(row[1]) == last.network_address and int(row[3], 16) & REFUSE for row in rows):
    raise SystemExit(0)
routes = [(row[0], ipaddress.ip_network(f"{read(row[1])}/{read(row[7])}"), read(row[2])) for row in rows]
near = [(device, net) for device, net, _ in routes if net.prefixlen > 0]
gateway = next((str(via) for _, net, via in routes if net.prefixlen == 0), None)
servers = [line.split()[1] for line in open("/etc/resolv.conf") if line.startswith("nameserver")]
for server in {ip for ip in map(ipaddress.ip_address, servers) if ip.version == 4 and not ip.is_loopback}:
    device = next((device for device, net in near if server in net), None)
    if device:
        change(ADD, ipaddress.ip_network(server), HOST, device=device)
    elif gateway:
        change(ADD, ipaddress.ip_network(server), HOST | VIA, gateway)
for device, net in near:
    change(DELETE, net, 0, device=device)
for net in map(ipaddress.ip_network, PRIVATE):
    change(ADD, net, REFUSE)
`;

/**
 * A second container sets the rules and ends. Only it has the right to change the network, so
 * the agent cannot take them back. They are gone after a stop, so each start needs this.
 */
export async function closeHost(engine: Engine, container: string, image: string): Promise<void> {
  const rights = ['--cap-drop', 'ALL', '--cap-add', 'NET_ADMIN'];
  const { errors, exitCode } = await ask(engine, [
    'run',
    '--rm',
    '--network',
    `container:${container}`,
    ...rights,
    '--entrypoint',
    'python3',
    image,
    '-c',
    CLOSE,
  ]);
  if (exitCode !== 0) {
    throw await explain(engine, errors);
  }
}
