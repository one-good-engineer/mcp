# One Good Engineer: MCP server and plugins

A public MCP server that checks whether another MCP server meets the published rules of the Claude and ChatGPT directories. It also answers questions about the services of [One Good Engineer](https://onegoodengineer.pl/en/), the studio that runs it.

```text
https://mcp.onegoodengineer.pl/mcp
```

No sign-in and no key. [Install instructions and terms](https://onegoodengineer.pl/en/plugin/).

In Claude, add it from the [directory listing](https://claude.ai/directory/one-good-engineer). In any other client, paste the address above.

| Tool | What it does |
|---|---|
| `check_mcp_server` | Reads a public server's tool list and reports missing titles and annotations. Never calls its tools. Shows the result as an MCP App card |
| `get_directory_requirements` | Lists submission requirements with a source for each |
| `get_studio_services` | Returns the studio's services and prices |
| `prepare_enquiry` | Returns a prefilled link to the contact form. Sends nothing |

## Claude Code

```bash
claude plugin marketplace add one-good-engineer/mcp
claude plugin install one-good-engineer@one-good-engineer
```

## GitHub Action

Fails the build when a tool lacks the title or annotations that the Claude and ChatGPT directories require, or has a name longer than 64 characters. It reads the tool list and never calls a tool. Start your server first, then point the action at it:

```yaml
- run: npm start &
- uses: one-good-engineer/mcp@check-v1
  with:
    url: http://localhost:3000/mcp
```

| Input | Default | Meaning |
|---|---|---|
| `url` | required | Address of the Streamable HTTP endpoint |
| `platform` | `both` | `claude`, `chatgpt` or `both` |
| `token` | none | Bearer token, sent only to the endpoint |
| `wait` | `30` | Seconds to keep trying while the server starts |

A server that cannot be checked also fails the build. Servers that only speak stdio are not supported. Passing does not predict directory approval.

## Research

[`research/`](research) holds a survey of tool annotations on 455 public servers. 36% had the titles and annotations that both directories require. [Read the results](https://onegoodengineer.pl/en/blog/mcp-tool-annotations-survey/).

## Development

```bash
npm install
npm test
npm run dev    # http://localhost:8797/mcp
npm run sync   # regenerates the OpenAI package, .mcp.json and server.json
```

The server address is stored in `endpoint.json`. Prices come from `https://onegoodengineer.pl/offer.json`. When a directory changes its rules, update `src/rules.ts` and `RULES_CHECKED` together.

A release goes to the [MCP Registry](https://registry.modelcontextprotocol.io) when a `v*` tag is pushed. The tag must match `version` in `server.json`.

MIT licensed.
