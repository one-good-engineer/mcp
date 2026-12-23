import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer, type RequestListener} from "node:http";
import type {AddressInfo} from "node:net";
import test from "node:test";

const good = {name: "read", title: "Read", annotations: {readOnlyHint: true, destructiveHint: false, openWorldHint: false}};
const onlyClaude = {name: "wipe", title: "Wipe", annotations: {destructiveHint: true}};

const serve = async (listener: RequestListener) => {
  const server = createServer(listener).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  return {url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`, close: () => server.close()};
};
const withTools = (tools: object[], token?: string): RequestListener => async (request, response) => {
  let text = "";
  for await (const chunk of request) text += chunk;
  if (token && request.headers.authorization !== `Bearer ${token}`) return void response.writeHead(401).end();
  const {id, method} = JSON.parse(text);
  if (id === undefined) return void response.writeHead(202).end();
  response.setHeader("content-type", "application/json");
  response.end(JSON.stringify({jsonrpc: "2.0", id, result: method === "initialize" ? {protocolVersion: "2025-06-18"} : {tools}}));
};
const run = (inputs: Record<string, string>) => new Promise<{code: number | null; out: string}>((resolve) => {
  const env = {...process.env, GITHUB_STEP_SUMMARY: "", INPUT_WAIT: "0", ...Object.fromEntries(Object.entries(inputs).map(([key, value]) => [`INPUT_${key.toUpperCase()}`, value]))};
  const child = spawn(process.execPath, ["action/check.ts"], {env});
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.on("close", (code) => resolve({code, out}));
});

test("the action passes a complete server and names the tool that breaks a rule", async () => {
  const [complete, partial] = await Promise.all([serve(withTools([good])), serve(withTools([good, onlyClaude]))]);
  assert.equal((await run({url: complete.url})).code, 0);
  const failed = await run({url: partial.url});
  assert.equal(failed.code, 1);
  assert.match(failed.out, /FAIL chatgpt: .*Missing on: wipe\./);
  assert.equal((await run({url: partial.url, platform: "claude"})).code, 0);
  complete.close();
  partial.close();
});

test("the action signs in with a token and never passes a server it could not check", async () => {
  const [locked, empty] = await Promise.all([serve(withTools([good], "s3cret")), serve(withTools([]))]);
  const signedIn = await run({url: locked.url, token: "s3cret"});
  assert.equal(signedIn.code, 0);
  assert.doesNotMatch(signedIn.out, /s3cret/);
  const unchecked: Record<string, string>[] = [{url: locked.url}, {url: locked.url, token: "wrong"}, {url: empty.url}, {url: "http://127.0.0.1:1/mcp"}, {url: "not an address"}];
  for (const inputs of unchecked) {
    assert.equal((await run(inputs)).code, 1, JSON.stringify(inputs));
  }
  locked.close();
  empty.close();
});

test("the action refuses an unknown platform and a malformed tool", async () => {
  const [complete, malformed] = await Promise.all([serve(withTools([good])), serve(withTools([good, null as unknown as object]))]);
  const unknown = await run({url: complete.url, platform: "gemini"});
  assert.equal(unknown.code, 1);
  assert.match(unknown.out, /Set platform/);
  const broken = await run({url: malformed.url});
  assert.equal(broken.code, 1);
  assert.match(broken.out, /tool no\. 2/);
  complete.close();
  malformed.close();
});

test("the action waits for a server that is still starting", async () => {
  const answer = withTools([good]);
  let refusals = 2;
  const slow = await serve((request, response) => refusals-- > 0 ? void response.writeHead(503).end() : answer(request, response));
  assert.equal((await run({url: slow.url, wait: "15"})).code, 0);
  slow.close();
});
