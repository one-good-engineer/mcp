// Draws a random sample of remote servers from the official MCP Registry and applies the same rules as check_mcp_server.
// Handshake and tools/list only, one server per site (the last two labels of the host name). Usage: node research/survey.ts <sample size> <seed> <output dir>
import {readFile, writeFile} from "node:fs/promises";
import {inspectServer, parseTarget} from "../src/remote.ts";
import {toolRules} from "../src/rules.ts";

const [size, seed, out] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4]];
const registry = "https://registry.modelcontextprotocol.io/v0.1/servers";
type Entry = {name: string; url: string};

async function frame(): Promise<{entries: Entry[]; total: number}> {
  const cached = await readFile(`${out}/frame.json`, "utf8").catch(() => null);
  if (cached) return JSON.parse(cached);
  const entries: Entry[] = [];
  let total = 0;
  let cursor = "";
  do {
    const query = new URLSearchParams({limit: "100", version: "latest", ...(cursor ? {cursor} : {})});
    const response = await fetch(`${registry}?${query}`);
    if (!response.ok) throw new Error(`Registry answered ${response.status}`);
    const page = await response.json();
    for (const {server, _meta} of page.servers) {
      if (_meta?.["io.modelcontextprotocol.registry/official"]?.status !== "active") continue;
      total++;
      const remote = server.remotes?.find((item: any) => item.type === "streamable-http" && !item.url.includes("{") && !item.headers?.some((header: any) => header.isRequired));
      if (remote) entries.push({name: server.name, url: remote.url});
    }
    cursor = page.metadata?.nextCursor ?? "";
  } while (cursor);
  await writeFile(`${out}/frame.json`, JSON.stringify({entries, total}));
  return {entries, total};
}

function shuffle<T>(items: T[]): T[] {
  let state = seed;
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const {entries, total} = await frame();
const site = (url: string) => new URL(url).hostname.split(".").slice(-2).join(".");
const sites = new Map<string, Entry[]>();
for (const entry of entries) {
  try {
    parseTarget(entry.url);
  } catch {
    continue;
  }
  sites.set(site(entry.url), [...(sites.get(site(entry.url)) ?? []), entry]);
}
// Every site has the same chance, however many servers it published.
const sample = shuffle([...sites.values()]).slice(0, size).map((group) => shuffle(group)[0]!);

const results: Record<string, unknown>[] = [];
const queue = [...sample];
await Promise.all(Array.from({length: 40}, async () => {
  for (let entry = queue.shift(); entry; entry = queue.shift()) {
    const server = await inspectServer(new URL(entry.url));
    if (server.status !== "listed" || !server.tools.length) {
      results.push({...entry, outcome: server.status === "listed" ? "no-tools" : server.status, reason: server.status === "failed" ? server.reason : undefined});
      continue;
    }
    const failing = Object.fromEntries(toolRules.map(({id, passes}) => [id, server.tools.filter((tool) => !passes(tool)).length]));
    const unannotated = server.tools.filter((tool) => !Object.keys(tool.annotations ?? {}).some((key) => key.endsWith("Hint"))).length;
    results.push({...entry, outcome: "listed", tools: server.tools.length, complete: server.complete, failing, unannotated});
  }
}));
await writeFile(`${out}/results.json`, JSON.stringify({seed, date: new Date().toISOString().slice(0, 10), registryActive: total, eligible: entries.length, sites: sites.size, results}));

const count = (outcome: string) => results.filter((item) => item.outcome === outcome).length;
const listed = results.filter((item) => item.outcome === "listed") as any[];
const passing = (...ids: string[]) => listed.filter((item) => ids.every((id) => !item.failing[id])).length;
console.log({total, eligible: entries.length, sampled: results.length, listed: listed.length, signIn: count("sign-in"), failed: count("failed"), noTools: count("no-tools")});
console.log({tools: listed.reduce((sum, item) => sum + item.tools, 0), claudeTitle: passing("claude-title"), claudeHints: passing("claude-hints"), claudeName: passing("claude-name"), claudeAll: passing("claude-title", "claude-hints", "claude-name"), chatgpt: passing("chatgpt-hints"), both: passing(...toolRules.map(({id}) => id)), noneAnnotated: listed.filter((item) => item.unannotated === item.tools).length});
