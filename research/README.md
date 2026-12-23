# Tool annotations on public MCP servers

How many public MCP servers meet the tool rules of the Claude and ChatGPT directories. Results and discussion: [MCP tool annotations: 37% of servers meet Claude and ChatGPT rules](https://onegoodengineer.pl/en/blog/mcp-tool-annotations-survey/).

`2026-12.json` holds one row per sampled server, without names: whether it listed its tools, how many there were and how many broke each rule. The rules are in [`src/rules.ts`](../src/rules.ts).

## Run it again

```bash
mkdir -p research/2027-01
node research/survey.ts 600 20270101 research/2027-01   # sample size, random seed, output folder
```

The script reads the whole official registry, draws one active remote server per domain and sends it a handshake and `tools/list`. It never calls a tool. A run takes about six minutes. The registry changes daily, so the same seed gives a different sample on another day.

The output folder contains server names and stays out of git. Do not publish a list of servers that failed: a missing annotation is not a fault unless the owner applied to a directory.
