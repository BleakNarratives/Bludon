export interface ModelServer extends AsyncDisposable {
  readonly url: string;
}

const HELLO = 'Hello from the server';
const MODELS = '{"data":[{"id":"small-model","context_length":32000}]}';
const OPENAI_STREAM = `data: {"id":"1","object":"chat.completion.chunk","created":0,"model":"small-model","choices":[{"index":0,"delta":{"role":"assistant","content":"${HELLO}"}}]}

data: {"id":"1","object":"chat.completion.chunk","created":0,"model":"small-model","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}

data: [DONE]

`;
const ANTHROPIC_STREAM = `event: message_start
data: {"type":"message_start","message":{"id":"1","type":"message","role":"assistant","model":"small-model","content":[],"usage":{"input_tokens":1,"output_tokens":1}}}

event: content_block_start
data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}

event: content_block_delta
data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"${HELLO}"}}

event: content_block_stop
data: {"type":"content_block_stop","index":0}

event: message_delta
data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":1}}

event: message_stop
data: {"type":"message_stop"}

`;

/** A real HTTP server that speaks both kinds of API, and answers only to the right key. */
export function startModelServer(key: string): ModelServer {
  const server = Bun.serve({
    fetch: (request) => {
      const { pathname } = new URL(request.url);
      const given =
        request.headers.get('x-api-key') ??
        request.headers.get('authorization')?.slice('Bearer '.length);
      if (key !== '' && given !== key) {
        return new Response('wrong key', { status: 401 });
      }
      switch (pathname) {
        case '/v1/models': {
          return new Response(MODELS);
        }
        case '/v1/chat/completions': {
          return stream(OPENAI_STREAM);
        }
        case '/v1/messages': {
          return stream(ANTHROPIC_STREAM);
        }
        default: {
          return new Response('not found', { status: 404 });
        }
      }
    },
    port: 0,
  });
  return {
    [Symbol.asyncDispose]: async () => server.stop(true),
    url: new URL('/v1', server.url).href,
  };
}

function stream(body: string): Response {
  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
}
