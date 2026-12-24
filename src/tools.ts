import {CARD_URI} from "./card.ts";
import {BadTarget, inspectServer, parseTarget} from "./remote.ts";
import {automaticRules, buildReport, manualRequirements, RULES_CHECKED} from "./rules.ts";
import {enquiryLink, loadOffer, offerPage, locales, packageIds, SITE, studio, type Locale} from "./studio.ts";

/** showPrices is off for ChatGPT, whose guidelines bar plugins from displaying subscription plans or selling services. */
export type ToolContext = {showPrices: boolean; allowCheck: (host: string) => Promise<boolean>; allowHost: (host: string) => Promise<boolean>; send: typeof fetch; today: string};
type ToolResult = {content: {type: "text"; text: string}[]; structuredContent?: Record<string, unknown>; isError?: true};
type Args = Record<string, unknown>;

const language = {type: "string", enum: [...locales], default: "en", description: "Language of the page and texts: en or pl. Amounts are in EUR for en and in PLN for pl."};
const servicesTitle = (showPrices: boolean) => `One Good Engineer: services${showPrices ? " and prices" : ""}`;
const readOnly = {readOnlyHint: true, destructiveHint: false, idempotentHint: true};

export const toolDefinitions = (showPrices: boolean) => [
  {
    name: "check_mcp_server",
    title: "Check an MCP server against directory rules",
    description: "Use this when the user wants to know whether an MCP server is ready to be submitted to the Claude Connectors Directory or as a ChatGPT plugin. Connects to the public address, reads its tool list and reports which tools miss a title or safety annotations. Never calls the server's tools and cannot see tools behind sign-in. It does not predict approval.",
    inputSchema: {type: "object", properties: {url: {type: "string", maxLength: 500, description: "Full https address of the MCP endpoint, for example https://example.com/mcp"}}, required: ["url"], additionalProperties: false},
    annotations: {title: "Check an MCP server against directory rules", ...readOnly, openWorldHint: true},
    _meta: {ui: {resourceUri: CARD_URI}, securitySchemes: [{type: "noauth"}]},
  },
  {
    name: "get_directory_requirements",
    title: "Directory submission requirements",
    description: "Use this when the user asks what is needed to publish an MCP server, connector or plugin in the Claude or ChatGPT directory. Returns a checklist with a link to the platform's own page for each item and the date the rules were read.",
    inputSchema: {type: "object", properties: {platform: {type: "string", enum: ["claude", "chatgpt"], description: "Leave out for both."}}, additionalProperties: false},
    annotations: {title: "Directory submission requirements", ...readOnly, openWorldHint: false},
    _meta: {securitySchemes: [{type: "noauth"}]},
  },
  {
    name: "get_studio_services",
    title: servicesTitle(showPrices),
    description: "Use this when the user asks about One Good Engineer, or wants to know what it takes to have an MCP server, ChatGPT plugin, Claude connector or MCP App built by a contractor. Returns this one studio's own scopes" + (showPrices ? " and prices" : "") + ", not a comparison of providers.",
    inputSchema: {type: "object", properties: {language}, additionalProperties: false},
    annotations: {title: servicesTitle(showPrices), ...readOnly, openWorldHint: false},
    _meta: {securitySchemes: [{type: "noauth"}]},
  },
  {
    name: "prepare_enquiry",
    title: "Prepare an enquiry to One Good Engineer",
    description: "Use this when the user wants to contact One Good Engineer about a project. Returns a link to the contact form with the project details filled in. Sends nothing: the user reviews the form, adds their own contact details and submits it.",
    inputSchema: {
      type: "object",
      properties: {
        product: {type: "string", maxLength: 200, description: "Address or name of the product"},
        question: {type: "string", maxLength: 1000, description: "What a customer should be able to ask an assistant, or what the project is about"},
        package: {type: "string", enum: [...packageIds]},
        language,
      },
      additionalProperties: false,
    },
    annotations: {title: "Prepare an enquiry to One Good Engineer", ...readOnly, openWorldHint: false},
    _meta: {securitySchemes: [{type: "noauth"}]},
  },
];

const ok = (data: Record<string, unknown>): ToolResult => ({content: [{type: "text", text: JSON.stringify(data)}], structuredContent: data});
const fail = (text: string): ToolResult => ({content: [{type: "text", text}], isError: true});

function invalidArgument(schema: {properties: Record<string, any>; required?: string[]}, args: Args): string | null {
  for (const name of schema.required ?? []) if (args[name] === undefined) return `Missing argument: ${name}.`;
  for (const [name, value] of Object.entries(args)) {
    const rule = Object.hasOwn(schema.properties, name) ? schema.properties[name] : null;
    if (!rule) return `Unknown argument. Allowed: ${Object.keys(schema.properties).join(", ")}.`;
    if (typeof value !== "string") return `${name} must be text.`;
    if (rule.maxLength && value.length > rule.maxLength) return `${name} is longer than ${rule.maxLength} characters.`;
    if (rule.enum && !rule.enum.includes(value)) return `${name} must be one of: ${rule.enum.join(", ")}.`;
  }
  return null;
}

export async function callTool(name: string, args: Args, context: ToolContext): Promise<ToolResult | null> {
  const definition = toolDefinitions(context.showPrices).find((tool) => tool.name === name);
  if (!definition) return null;
  const problem = invalidArgument(definition.inputSchema, args);
  if (problem) return fail(problem);
  const locale = (args.language as Locale | undefined) ?? "en";

  if (name === "check_mcp_server") {
    let target: URL;
    try {
      target = parseTarget(args.url as string);
    } catch (error) {
      if (error instanceof BadTarget) return fail(error.message);
      throw error;
    }
    if (!(await context.allowCheck(target.hostname))) return fail("Too many checks right now. Try again in a minute.");
    return ok(buildReport(target.origin + target.pathname, await inspectServer(target, context.send, context.allowHost), context.today));
  }
  if (name === "get_directory_requirements") {
    const requirements = [...automaticRules, ...manualRequirements].filter((item) => !args.platform || item.platform === args.platform).map(({platform, text, source}) => ({platform, requirement: text, source}));
    return ok({rulesReadOn: RULES_CHECKED, requirements, guide: `${SITE}/en/blog/product-in-chatgpt-claude-gemini/`});
  }
  if (name === "get_studio_services") {
    const offer = await loadOffer(locale, context.send);
    if (!offer) return ok({...studio, integrations: {unavailable: "The offer could not be loaded now.", page: offerPage(locale)}});
    if (context.showPrices) return ok({...studio, integrations: offer, note: "Net prices. This is the studio's own offer."});
    const scopes = offer.packages.filter(({id}) => id !== "care").map(({id, name, body, outputs}) => ({id, name, body, outputs}));
    return ok({...studio, integrations: {page: offer.page, scopes}, note: "This is the studio's own offer. Details are on the page."});
  }
  return ok({
    link: enquiryLink(locale, {package: args.package as string, product: args.product as string, question: args.question as string}),
    sent: false,
    next: "Open the link, check the details, add your name and contact, and submit the form.",
  });
}
