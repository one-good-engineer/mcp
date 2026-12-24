# Tool annotations on public MCP servers

How many public MCP servers meet the tool rules of the Claude and ChatGPT directories. Results and discussion: [MCP tool annotations: 36% of servers meet Claude and ChatGPT rules](https://onegoodengineer.pl/en/blog/mcp-tool-annotations-survey/).

`2026-12.json` holds one row per sampled server, without names: whether it listed its tools, how many there were and how many broke each rule. The rules are in [`src/rules.ts`](../src/rules.ts).

## Sign-in

`2026-12-signin.json` covers the 276 sampled servers that answered 401: whether they publish what a client needs to start an OAuth sign-in. Results: [MCP OAuth for Claude and ChatGPT](https://onegoodengineer.pl/en/blog/mcp-oauth-claude-chatgpt/). `node research/signin.ts <output folder>` runs it after the survey, and `python3 research/verify_signin.py <output folder>` repeats every server with a separate client. Both read public metadata only: they register no client and start no sign-in.

## Size of tool definitions

`2026-12-size.json` gives the number of tools on 453 of the servers and the characters in their names, descriptions and input schemas, which a client may have to give the model before the first question. Results: [MCP vs API](https://onegoodengineer.pl/en/blog/mcp-vs-api/). Run it with `node research/size.ts <output folder>`.

## Run it again

```bash
mkdir -p research/2027-01
node research/survey.ts 800 20270101 research/2027-01   # sample size, random seed, output folder
```

The script reads the whole official registry, draws domains at random (the last two labels of the host name) and one active remote server from each and sends it a handshake and `tools/list`. It never calls a tool. `python3 research/verify.py research/2027-01` repeats 40 of the servers with a client that shares no code with the first one. The registry changes daily, so the same seed gives a different sample on another day.

The output folder contains server names and stays out of git. Do not publish a list of servers that failed: a missing annotation is not a fault unless the owner applied to a directory.
