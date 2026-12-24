// For the sampled servers that required sign-in: can a client discover how to sign in, following the MCP authorization spec?
// Reads public metadata only. Registers no client and starts no sign-in. Usage: node research/signin.ts <survey output dir>
import {readFile, writeFile} from "node:fs/promises";
import {parseTarget} from "../src/remote.ts";

const out = process.argv[2];
const {results} = JSON.parse(await readFile(`${out}/results.json`, "utf8"));
const timeout = () => AbortSignal.timeout(10_000);
type Json = Record<string, any>;

async function json(address: string): Promise<Json | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(parseTarget(address), {signal: timeout(), headers: {accept: "application/json", "user-agent": "mcp-directory-check/1.0"}});
      if (response.status >= 500 && !attempt) continue;
      const value = response.status === 200 ? JSON.parse(await response.text()) : null;
      return value && typeof value === "object" ? value : null;
    } catch {
      // A second attempt separates a slow server from a missing document.
    }
  }
  return null;
}

async function firstOf(addresses: string[], valid: (value: Json) => boolean) {
  for (const address of new Set(addresses)) {
    const value = await json(address);
    if (value && valid(value)) return value;
  }
  return null;
}

const tail = (url: URL) => (url.pathname === "/" ? "" : url.pathname.replace(/\/$/, ""));

async function inspect(address: string) {
  const target = new URL(address);
  const hello = await fetch(target, {
    method: "POST", redirect: "manual", signal: timeout(),
    headers: {"content-type": "application/json", accept: "application/json, text/event-stream", "user-agent": "mcp-directory-check/1.0"},
    body: JSON.stringify({jsonrpc: "2.0", id: 1, method: "initialize", params: {protocolVersion: "2025-11-25", capabilities: {}, clientInfo: {name: "mcp-directory-check", version: "1.0.0"}}}),
  }).catch(() => null);
  if (!hello) return {status: 0};
  await hello.body?.cancel().catch(() => {});
  const challenge = hello.headers.get("www-authenticate") ?? "";
  const announced = challenge.match(/resource_metadata="?([^",\s]+)/)?.[1];
  const wellKnown = `${target.origin}/.well-known/oauth-protected-resource`;
  const resource = await firstOf([...(announced ? [new URL(announced, target).href] : []), `${wellKnown}${tail(target)}`, wellKnown], (value) => Array.isArray(value.authorization_servers) && typeof value.authorization_servers[0] === "string");
  const declared = typeof resource?.resource === "string" ? resource.resource : "";
  const base = {status: hello.status, announced: Boolean(announced), resource: Boolean(resource), declared, issuer: resource?.authorization_servers[0], matches: declared === address, matchesLoosely: declared.replace(/\/$/, "") === address.replace(/\/$/, "")};
  if (!resource || !URL.canParse(resource.authorization_servers[0])) return base;
  const issuer = new URL(resource.authorization_servers[0]);
  const path = tail(issuer);
  const metadata = await firstOf([
    `${issuer.origin}/.well-known/oauth-authorization-server${path}`,
    `${issuer.origin}/.well-known/openid-configuration${path}`,
    `${issuer.origin}${path}/.well-known/openid-configuration`,
  ], (value) => typeof value.authorization_endpoint === "string" && typeof value.token_endpoint === "string");
  if (!metadata) return {...base, authorization: false};
  const includes = (name: string, wanted: string) => Array.isArray(metadata[name]) && metadata[name].includes(wanted);
  return {
    ...base, authorization: true, issuerMatches: metadata.issuer === resource.authorization_servers[0], s256: includes("code_challenge_methods_supported", "S256"),
    registration: typeof metadata.registration_endpoint === "string",
    clientDocument: metadata.client_id_metadata_document_supported === true, publicClient: includes("token_endpoint_auth_methods_supported", "none"),
  };
}

const queue = results.filter((entry: Json) => entry.outcome === "sign-in");
const rows: Json[] = [];
await Promise.all(Array.from({length: 40}, async () => {
  for (let entry = queue.shift(); entry; entry = queue.shift()) rows.push({name: entry.name, url: entry.url, ...(await inspect(entry.url))});
}));
await writeFile(`${out}/signin.json`, JSON.stringify({date: new Date().toISOString().slice(0, 10), rows}));

const identity = (row: Json) => row.registration || (row.clientDocument && row.publicClient);
const count = (label: string, test: (row: Json) => unknown) => console.log(label.padEnd(44), rows.filter(test).length);
count("sampled", () => true);
count("still asks for sign-in with 401", (row) => row.status === 401);
const asks = (row: Json) => row.status === 401;
count("  names the metadata address in the 401", (row) => asks(row) && row.announced);
count("  resource metadata found", (row) => asks(row) && row.resource);
count("  resource equals the server address", (row) => asks(row) && row.matches);
count("  resource equals it but for a final slash", (row) => asks(row) && row.matchesLoosely);
count("  authorization server metadata found", (row) => asks(row) && row.authorization);
count("  advertises S256", (row) => asks(row) && row.s256);
count("  dynamic registration", (row) => asks(row) && row.registration);
count("  client id documents, public client", (row) => asks(row) && row.clientDocument && row.publicClient);
count("  client id documents without 'none'", (row) => asks(row) && row.clientDocument && !row.publicClient);
count("  a client can identify itself", (row) => asks(row) && row.authorization && identity(row));
count("  complete", (row) => asks(row) && row.s256 && identity(row));
count("  complete, issuer written differently", (row) => asks(row) && row.s256 && identity(row) && !row.issuerMatches);
console.log("other statuses", Object.entries(Object.groupBy(rows.filter((row) => !asks(row)), (row) => String(row.status))).map(([status, group]) => `${status}: ${group!.length}`).join(", "));
