// The two directories want different manifests around the same skill, logo and address.
// endpoint.json holds the address once; everything that repeats it is generated here.
import {cp, mkdir, readFile, rm, writeFile} from "node:fs/promises";

const root = new URL("../", import.meta.url);
const read = async (path) => JSON.parse(await readFile(new URL(path, root), "utf8"));
const write = (path, value) => writeFile(new URL(path, root), `${JSON.stringify(value, null, 2)}\n`);
const {url} = await read("endpoint.json");
const claude = await read("plugins/claude/.claude-plugin/plugin.json");
const {name, version, description} = claude;

await write("plugins/claude/.mcp.json", {mcpServers: {[name]: {type: "http", url}}});
await rm(new URL("plugins/openai/", root), {recursive: true, force: true});
await mkdir(new URL("plugins/openai/assets/", root), {recursive: true});
await cp(new URL("plugins/claude/skills/", root), new URL("plugins/openai/skills/", root), {recursive: true});
await cp(new URL("plugins/claude/logo.png", root), new URL("plugins/openai/assets/logo.png", root));
for (const file of ["LICENSE", "README.md"]) await cp(new URL(`plugins/claude/${file}`, root), new URL(`plugins/openai/${file}`, root));
await write("plugins/openai/plugin.json", {
  $schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json", name, version, description,
  extensions: {"com.openai": {interface: {
    displayName: "One Good Engineer", shortDescription: "Check your MCP server", longDescription: description, developerName: "One Good Engineer",
    category: "Developer Tools", capabilities: [], websiteURL: claude.homepage, supportURL: claude.supportUrl, privacyPolicyURL: claude.privacyPolicyUrl,
    termsOfServiceURL: claude.termsOfServiceUrl, composerIcon: "./assets/logo.png", logo: "./assets/logo.png",
  }}},
});
await write("plugins/openai/mcp.json", {
  $schema: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
  mcpServers: {[name]: {type: "streamable-http", url: url.replace(/\/mcp$/, "/chatgpt"), extensions: {"com.openai": {auth: {type: "none"}}}}},
});
await write("server.json", {
  $schema: "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json", name: "io.github.one-good-engineer/mcp", title: "One Good Engineer",
  description: "Check an MCP server against the published Claude and ChatGPT directory rules.", version, websiteUrl: claude.homepage,
  repository: {url: claude.repository, source: "github"}, remotes: [{type: "streamable-http", url}],
});
