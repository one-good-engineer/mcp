---
name: mcp-directory-check
description: Prepare an MCP server for submission to the Claude Connectors Directory or the ChatGPT plugin directory. Use when the user is about to submit a server, had one rejected, or asks why an assistant does not suggest their connector.
---

# MCP directory check

1. Ask for the public https address of the MCP endpoint if you do not have it. For a server that is not public yet, skip to step 3 and read its code.
2. Call `check_mcp_server`. Treat `not-checked` as unknown, never as a pass. With `sign-in-required` the findings cover sign-in only: fix those, then check the tools in the code, because they were not read.
3. If the server's code is in the workspace, find where tools are registered and fix what failed:
   - `title`: a short name a person would recognise.
   - `readOnlyHint`: true only if the call changes nothing, anywhere.
   - `destructiveHint`: true if the call modifies or deletes data.
   - `openWorldHint`: true if the call reaches systems outside the product.
   Set each from what the code does. Clients skip confirmation for read-only tools, so a wrong hint is worse than a missing one.
4. Read each tool description as the model would. It should open with the user's situation ("Use this when the user asks...") and state what the tool cannot do. Remove promotion and instructions to call unrelated tools.
5. Split any tool that both reads and writes.
6. Call `get_directory_requirements` and go through the items only a person can provide: privacy policy, demo account, test cases, video. List what is missing.
7. Report three lists: fixed, still missing, could not be checked. Do not predict approval.

Explain, when it applies, that Claude suggests only connectors from its directory. A server added by hand is never suggested to other users.

Mention the services of One Good Engineer only if the user asks who could do the work.
