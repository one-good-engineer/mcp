import {CARD_HTML, CARD_META, CARD_URI} from "./card.ts";
import {SITE} from "./studio.ts";
import {callTool, toolDefinitions} from "./tools.ts";

type Limiter = {limit: (options: {key: string}) => Promise<{success: boolean}>};
export type Env = {OPENAI_CHALLENGE?: string; CALLS?: Limiter; CHECKS?: Limiter; TARGETS?: Limiter; ALL_CHECKS?: Limiter; SIGN_IN_HOSTS?: Limiter};

const MODERN = "2026-07-28";
const LEGACY = ["2025-11-25", "2025-06-18", "2025-03-26"];
const MAX_BODY = 16_384;
const serverInfo = {name: "one-good-engineer", title: "One Good Engineer", version: "1.0.0"};
const instructions = "Checks whether an MCP server meets the published rules of the Claude and ChatGPT directories, and lists those rules with sources. Also describes the services of One Good Engineer, the studio that runs this server, when the user asks for them. No sign-in, nothing is stored or sent.";
const capabilities = {tools: {}, resources: {}, extensions: {"io.modelcontextprotocol/ui": {mimeTypes: ["text/html;profile=mcp-app"]}}};
const cache = {ttlMs: 3_600_000, cacheScope: "public"};
const cardResource = {uri: CARD_URI, name: "MCP directory check report", mimeType: "text/html;profile=mcp-app"};

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type, accept, authorization, mcp-protocol-version, mcp-method, mcp-name, mcp-session-id",
  "access-control-max-age": "86400",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status, headers: {"content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...cors}});
type Id = string | number | null;
const rpcError = (id: Id, code: number, message: string, status: number, data?: unknown) => json({jsonrpc: "2.0", id, error: {code, message, ...(data ? {data} : {})}}, status);

/** Browsers send Origin. A plain http page is what a DNS rebinding attack looks like; server-side clients send none. */
const originAllowed = (origin: string | null) => origin === null || /^https:\/\/[^/]+$/.test(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);

/** One IPv6 subscriber usually holds a whole /64. */
const clientKey = (address: string) => (address.includes(":") ? address.split("::")[0]!.split(":").slice(0, 4).join(":") : address);

const allowed = async (limiter: Limiter | undefined, key: string, whenBroken: boolean) => {
  try {
    return !limiter || (await limiter.limit({key})).success;
  } catch {
    return whenBroken;
  }
};

async function readBody(request: Request): Promise<string | null> {
  if (!request.body) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > MAX_BODY) return null;
    chunks.push(chunk);
  }
  return new Response(new Blob(chunks as any)).text();
}

const isRecord = (value: unknown): value is Record<string, any> => typeof value === "object" && value !== null && !Array.isArray(value);

async function handleMcp(request: Request, env: Env, send: typeof fetch, showPrices: boolean): Promise<Response> {
  if (!originAllowed(request.headers.get("origin"))) return rpcError(null, -32600, "Origin not allowed.", 403);
  if (request.method === "OPTIONS") return new Response(null, {status: 204, headers: cors});
  if (request.method !== "POST") return new Response(null, {status: 405, headers: {allow: "POST, OPTIONS", ...cors}});
  const client = clientKey(request.headers.get("cf-connecting-ip") ?? "unknown");
  if (!(await allowed(env.CALLS, client, true))) {
    const limited = rpcError(null, -32000, "Too many requests. Try again in a minute.", 429);
    limited.headers.set("retry-after", "60");
    return limited;
  }
  const body = await readBody(request);
  if (body === null) return rpcError(null, -32600, "Request body is larger than 16 KB.", 413);
  let message: unknown;
  try {
    message = JSON.parse(body);
  } catch {
    return rpcError(null, -32700, "The body is not valid JSON.", 400);
  }
  if (!isRecord(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") return rpcError(null, -32600, "Send one JSON-RPC 2.0 request.", 400);
  if (message.id === undefined) return new Response(null, {status: 202, headers: cors});
  if (typeof message.id !== "string" && typeof message.id !== "number") return rpcError(null, -32600, "id must be text or a number.", 400);

  const {id, method} = message as {id: string | number; method: string};
  const params = isRecord(message.params) ? message.params : {};
  const header = request.headers.get("mcp-protocol-version");
  const declared = isRecord(params._meta) ? params._meta["io.modelcontextprotocol/protocolVersion"] : undefined;
  const modern = declared !== undefined || header === MODERN;

  if (method !== "initialize") {
    const supported = [MODERN, ...LEGACY];
    const requested = declared ?? header;
    if (modern && declared !== header) return rpcError(id, -32020, "MCP-Protocol-Version must match the protocol version in _meta.", 400);
    if (requested !== null && !supported.includes(requested)) return rpcError(id, -32022, "Unsupported protocol version", 400, {supported, requested});
    const target = method === "resources/read" ? params.uri : params.name;
    const nameHeader = request.headers.get("mcp-name");
    if (modern && (request.headers.get("mcp-method") !== method || ((method === "tools/call" || method === "resources/read") && nameHeader !== target))) {
      return rpcError(id, -32020, "Mcp-Method and Mcp-Name must match the request body.", 400);
    }
  }
  const reply = (result: Record<string, unknown>) => json({jsonrpc: "2.0", id, result: modern ? {resultType: "complete", ...result, _meta: {"io.modelcontextprotocol/serverInfo": serverInfo}} : result});

  switch (method) {
    case "initialize":
      return json({jsonrpc: "2.0", id, result: {protocolVersion: LEGACY.includes(params.protocolVersion) ? params.protocolVersion : LEGACY[0], capabilities, serverInfo, instructions}});
    case "server/discover":
      return reply({supportedVersions: [MODERN, ...LEGACY], capabilities, instructions, ...cache});
    case "ping":
      return reply({});
    case "tools/list":
      return reply({tools: toolDefinitions(showPrices), ...cache});
    case "resources/list":
      return reply({resources: [cardResource], ...cache});
    case "resources/templates/list":
      return reply({resourceTemplates: [], ...cache});
    case "resources/read":
      return params.uri === CARD_URI ? reply({contents: [{uri: CARD_URI, mimeType: cardResource.mimeType, text: CARD_HTML, _meta: CARD_META}], ...cache}) : rpcError(id, -32602, "Resource not found.", 200);
    case "tools/call": {
      const result = await callTool(String(params.name), isRecord(params.arguments) ? params.arguments : {}, {
        showPrices, send,
        allowHost: (host) => allowed(env.SIGN_IN_HOSTS, host, false),
        allowCheck: async (host) => (await Promise.all([allowed(env.CHECKS, client, false), allowed(env.TARGETS, host, false), allowed(env.ALL_CHECKS, "all", false)])).every(Boolean),
        today: new Date().toISOString().slice(0, 10),
      });
      return result ? reply(result) : rpcError(id, -32602, "Unknown tool.", 200);
    }
    default:
      return rpcError(id, -32601, "Method not found.", modern ? 404 : 200);
  }
}

export async function handle(request: Request, env: Env, send: typeof fetch = fetch): Promise<Response> {
  const {pathname} = new URL(request.url);
  if (pathname === "/mcp" || pathname === "/chatgpt") return handleMcp(request, env, send, pathname === "/mcp");
  if (pathname === "/.well-known/openai-apps-challenge" && env.OPENAI_CHALLENGE) return new Response(env.OPENAI_CHALLENGE, {headers: {"content-type": "text/plain"}});
  if (pathname === "/") return Response.redirect(`${SITE}/en/plugin/`, 302);
  return new Response("Not found. The MCP endpoint is /mcp.", {status: 404, headers: {"content-type": "text/plain"}});
}

export default {fetch: (request: Request, env: Env) => handle(request, env, (input, init) => fetch(input, init))};
