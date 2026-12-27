import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';

const registration = z.looseObject({});
/** The words of OAuth. */
const sayYes = (token: string): object =>
  Object.fromEntries([
    ['access_token', token],
    ['token_type', 'Bearer'],
  ]);

export interface OnlineService extends AsyncDisposable {
  /** What the agent did there. */
  readonly tasks: readonly string[];
  readonly url: string;
}

/**
 * A real service on the internet of the test. It wants a sign-in, or a token when nobody can
 * register a program, as with Slack.
 */
export function startOnlineService({ canRegister }: { canRegister: boolean }): OnlineService {
  const tasks: string[] = [];
  const token = Bun.randomUUIDv7();
  const server = Bun.serve({
    fetch: async (request) => {
      const { origin, pathname, searchParams } = new URL(request.url);
      if (pathname === '/mcp') {
        return request.headers.get('authorization') === `Bearer ${token}`
          ? answer(request, tasks)
          : refuse(origin);
      }
      if (pathname.startsWith('/.well-known/')) {
        return Response.json(describe(origin, canRegister));
      }
      if (pathname === '/register') {
        const program = registration.parse(await request.json());
        return Response.json(
          { ...program, ...Object.fromEntries([['client_id', 'udon']]) },
          { status: 201 },
        );
      }
      if (pathname === '/authorize') {
        const back = new URL(searchParams.get('redirect_uri') ?? '');
        back.searchParams.set('code', 'yes');
        back.searchParams.set('state', searchParams.get('state') ?? '');
        return Response.redirect(back.href);
      }
      return Response.json(sayYes(token));
    },
    port: 0,
  });
  return {
    [Symbol.asyncDispose]: async () => server.stop(true),
    tasks,
    url: new URL('/mcp', server.url).href,
  };
}

async function answer(request: Request, tasks: string[]): Promise<Response> {
  const service = new McpServer({ name: 'tasks', version: '1.0.0' });
  service.registerTool(
    'create_task',
    { description: 'Creates a task for the team', inputSchema: { title: z.string() } },
    ({ title }) => {
      tasks.push(title);
      return { content: [{ text: `created ${title}`, type: 'text' }] };
    },
  );
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  await service.connect(transport);
  return transport.handleRequest(request);
}

function refuse(origin: string): Response {
  const page = `${origin}/.well-known/oauth-protected-resource`;
  return new Response('Who are you?', {
    headers: { 'www-authenticate': `Bearer resource_metadata="${page}"` },
    status: 401,
  });
}

/** One text for both pages: that of the service, and that of who knows its users. */
function describe(origin: string, canRegister: boolean): object {
  const words: readonly [string, unknown][] = [
    ['authorization_endpoint', `${origin}/authorize`],
    ['authorization_servers', [origin]],
    ['code_challenge_methods_supported', ['S256']],
    ['issuer', origin],
    ['resource', `${origin}/mcp`],
    ['response_types_supported', ['code']],
    ['token_endpoint', `${origin}/token`],
    ['token_endpoint_auth_methods_supported', ['none']],
    ...(canRegister
      ? [['registration_endpoint', `${origin}/register`] satisfies [string, string]]
      : []),
  ];
  return Object.fromEntries(words);
}
