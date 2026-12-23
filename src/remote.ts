// Talks to a stranger's MCP server: handshake and tools/list only, never tools/call.

const TIMEOUT_MS = 8000;
const MAX_BYTES = 1_000_000;
const MAX_PAGES = 5;
const MODERN = "2026-07-28";
const LEGACY = "2025-11-25";

export type RemoteTool = {name?: unknown; title?: unknown; description?: unknown; annotations?: Record<string, unknown>; _meta?: Record<string, unknown>};
export type RemoteServer =
  | {status: "listed"; protocol: string; tools: RemoteTool[]; complete: boolean}
  | {status: "sign-in"; resourceMetadata: boolean}
  | {status: "failed"; reason: string};

export class BadTarget extends Error {}

/** Public https hosts by name only. IP literals and local names never reach fetch. */
export function parseTarget(input: string): URL {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new BadTarget("Give the full https address of the MCP endpoint, for example https://example.com/mcp.");
  }
  const host = url.hostname.toLowerCase().replace(/\.+$/, "");
  if (url.protocol !== "https:" || url.port || url.username || url.password) throw new BadTarget("Only https addresses on the default port, without credentials, can be checked.");
  if (!host.includes(".") || host.startsWith("[") || /^[\d.]+$/.test(host) || /(^|\.)(localhost|local|internal|lan|home|arpa|test|invalid)$/.test(host)) throw new BadTarget("Only public hosts can be checked.");
  url.hash = "";
  return url;
}

type Reply = {status: number; message: Record<string, any> | null; session: string | null; challenge: string | null};

const readJson = (response: Response) => readMessage(response, null);

/** Reads until the reply to `id` arrives. With a null id, reads one plain JSON object. */
async function readMessage(response: Response, id: number | null): Promise<Record<string, any> | null> {
  if (!response.body) return null;
  const sse = (response.headers.get("content-type") ?? "").includes("text/event-stream");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  const parse = (raw: string) => {
    try {
      const value = JSON.parse(raw);
      return value && typeof value === "object" && (id === null || value.id === id) ? value : null;
    } catch {
      return null;
    }
  };
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (value) {
        bytes += value.byteLength;
        if (bytes > MAX_BYTES) throw new Error("The response is larger than 1 MB.");
        text += decoder.decode(value, {stream: true});
      }
      if (sse) {
        const events = text.split(/\r?\n\r?\n/);
        text = done ? "" : events.pop() ?? "";
        for (const event of events) {
          const found = parse(event.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n"));
          if (found) return found;
        }
      }
      if (done) return sse ? null : parse(text);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function inspectServer(target: URL, send: typeof fetch = fetch): Promise<RemoteServer> {
  let nextId = 1;
  const deadline = AbortSignal.timeout(TIMEOUT_MS * 2);

  const post = async (method: string, params: Record<string, unknown>, extra: Record<string, string>, notify = false): Promise<Reply> => {
    const id = nextId++;
    const response = await send(target.href, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.any([deadline, AbortSignal.timeout(TIMEOUT_MS)]),
      headers: {"content-type": "application/json", accept: "application/json, text/event-stream", "user-agent": "mcp-directory-check/1.0", ...extra},
      body: JSON.stringify({jsonrpc: "2.0", ...(notify ? {} : {id}), method, params}),
    });
    const message = notify || !response.ok && response.status !== 400 && response.status !== 404 ? null : await readMessage(response, id);
    if (!message) await response.body?.cancel().catch(() => {});
    return {status: response.status, message, session: response.headers.get("mcp-session-id"), challenge: response.headers.get("www-authenticate")};
  };

  const list = async (params: Record<string, unknown>, headers: Record<string, string>, protocol: string): Promise<RemoteServer | Reply> => {
    const tools: RemoteTool[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const reply = await post("tools/list", {...params, ...(cursor ? {cursor} : {})}, headers);
      const batch = reply.message?.result?.tools;
      if (!Array.isArray(batch)) return page ? {status: "listed", protocol, tools, complete: false} : reply;
      // A malformed entry stays as an empty tool, so it fails the rules instead of disappearing.
      tools.push(...batch.map((tool) => (tool && typeof tool === "object" ? tool : {})));
      cursor = reply.message?.result?.nextCursor;
      if (typeof cursor !== "string" || !cursor) return {status: "listed", protocol, tools, complete: true};
    }
    return {status: "listed", protocol, tools, complete: false};
  };

  const needsSignIn = (reply: Reply) => reply.status === 401 || (reply.status === 403 && reply.challenge !== null);

  const signIn = async (challenge: string | null): Promise<RemoteServer> => {
    const base = `${target.origin}/.well-known/oauth-protected-resource`;
    const addresses = new Set([`${base}${target.pathname === "/" ? "" : target.pathname}`, base]);
    const announced = challenge?.match(/resource_metadata="([^"]+)"/)?.[1];
    if (announced) {
      try {
        addresses.add(parseTarget(announced).href);
      } catch {
        // A metadata address we would not fetch for a user is not fetched for a server either.
      }
    }
    const probes = [...addresses].map(async (address) => {
      const response = await send(address, {redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS)});
      if (response.status !== 200) {
        await response.body?.cancel().catch(() => {});
        return false;
      }
      const metadata = await readJson(response);
      return typeof metadata?.resource === "string" && Array.isArray(metadata.authorization_servers);
    });
    const results = await Promise.allSettled(probes);
    return {status: "sign-in", resourceMetadata: results.some((result) => result.status === "fulfilled" && result.value)};
  };

  const clientInfo = {name: "mcp-directory-check", version: "1.0.0"};
  try {
    const hello = await post("initialize", {protocolVersion: LEGACY, capabilities: {}, clientInfo}, {});
    if (needsSignIn(hello)) return await signIn(hello.challenge);
    if (hello.status >= 300 && hello.status < 400) return {status: "failed", reason: "The address redirects. Give the final MCP endpoint."};
    const agreed = hello.message?.result?.protocolVersion;
    if (typeof agreed === "string" && /^\d{4}-\d{2}-\d{2}$/.test(agreed)) {
      const headers = {"mcp-protocol-version": agreed, ...(hello.session ? {"mcp-session-id": hello.session} : {})};
      await post("notifications/initialized", {}, headers, true);
      const listed = await list({}, headers, agreed);
      if (!("message" in listed)) return listed;
      return needsSignIn(listed) ? await signIn(listed.challenge) : {status: "failed", reason: `The handshake worked, but tools/list returned no tools (HTTP ${listed.status}).`};
    }
    const meta = {"io.modelcontextprotocol/protocolVersion": MODERN, "io.modelcontextprotocol/clientInfo": clientInfo, "io.modelcontextprotocol/clientCapabilities": {}};
    const modern = await list({_meta: meta}, {"mcp-protocol-version": MODERN, "mcp-method": "tools/list"}, MODERN);
    if (!("message" in modern)) return modern;
    return needsSignIn(modern) ? await signIn(modern.challenge) : {status: "failed", reason: `No MCP response at this address (HTTP ${hello.status}).`};
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("The response")) return {status: "failed", reason: error.message};
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return {status: "failed", reason: timedOut ? "The server did not answer in time." : "The server could not be reached."};
  }
}
