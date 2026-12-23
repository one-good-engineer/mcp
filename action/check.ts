// Applies the rules of check_mcp_server in CI. Reads tools/list and never calls a tool.
import {appendFileSync} from "node:fs";
import {inspectServer, type RemoteServer} from "../src/remote.ts";
import {buildReport, RULES_CHECKED} from "../src/rules.ts";

const input = (name: string, fallback = "") => process.env[`INPUT_${name.toUpperCase()}`]?.trim() || fallback;

const stop: (message: string) => never = (message) => {
  console.log(`::error title=MCP directory check::${message}`);
  return process.exit(1) as never;
};

const address = process.argv[2] ?? input("url");
const platform = process.argv[3] ?? input("platform", "both");
const token = input("token");
const seconds = Number(input("wait", "30"));

if (!URL.canParse(address) || !/^https?:$/.test(new URL(address).protocol)) stop("Set url to the full http or https address of the MCP endpoint.");
if (!["claude", "chatgpt", "both"].includes(platform)) stop("Set platform to claude, chatgpt or both.");
if (!(seconds >= 0)) stop("Set wait to a number of seconds.");

const target = new URL(address);
const send: typeof fetch = (request, init) => {
  if (!token || String(request) !== target.href) return fetch(request, init);
  const headers = new Headers(init?.headers);
  headers.set("authorization", `Bearer ${token}`);
  return fetch(request, {...init, headers});
};

const deadline = Date.now() + seconds * 1000;
let server: RemoteServer = await inspectServer(target, send);
while (server.status === "failed" && Date.now() < deadline) {
  await new Promise((resolve) => setTimeout(resolve, 1000));
  server = await inspectServer(target, send);
}

if (server.status === "failed") stop(`Not checked. ${server.reason}`);
if (server.status === "sign-in") stop(token ? "The server refused the token." : "The server requires sign-in. Pass a token.");

const report = buildReport(target.href, server, "");
if (!report.findings.length) stop("Not checked. The server listed no tools.");

const findings = report.findings.filter((finding) => platform === "both" || finding.platform === platform);
const lines = findings.map(({passed, platform: owner, requirement, failingCount, failingTools, source}) => {
  const hidden = failingCount - failingTools.length;
  const tools = passed ? "" : `${failingTools.join(", ")}${hidden ? ` and ${hidden} more` : ""}`;
  console.log(`${passed ? "ok  " : "FAIL"} ${owner}: ${requirement}${passed ? "" : ` Missing on: ${tools}. Rule: ${source}`}`);
  return `| ${passed ? "✅" : "❌"} | ${owner} | [${requirement}](${source}) | ${tools} |`;
});

if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, ["### MCP directory check", "", `${report.toolCount} tools. Rules read on ${RULES_CHECKED}. Passing does not predict directory approval.`, "", "| | Directory | Rule | Tools to fix |", "|---|---|---|---|", ...lines, ""].join("\n"));
}

if (report.outcome === "partly-checked") stop(`Only the first ${report.toolCount} tools could be read, so the result is incomplete.`);
const failed = findings.filter((finding) => !finding.passed).length;
if (failed) stop(`${failed} of ${findings.length} directory rules failed.`);
console.log(`All ${findings.length} rules passed on ${report.toolCount} tools.`);
