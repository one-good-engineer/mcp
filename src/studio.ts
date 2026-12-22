export const SITE = "https://onegoodengineer.pl";
export const locales = ["en", "pl"] as const;
export type Locale = (typeof locales)[number];
export const packageIds = ["audit", "launch", "full", "care"] as const;

type OfferPackage = {id: string; name: string; price: string; unit: string; body: string; outputs: string[]};
export type Offer = {page: string; packages: OfferPackage[]};

const pages = {en: "/en/chatgpt-claude-integrations/", pl: "/integracje-chatgpt-claude/"} as const;

export const offerPage = (locale: Locale) => SITE + pages[locale];

/** The site publishes offer.json from the same file its page renders, so prices have one source. */
export async function loadOffer(locale: Locale, send: typeof fetch = fetch): Promise<Offer | null> {
  try {
    const response = await send(`${SITE}/offer.json`, {signal: AbortSignal.timeout(5000), cf: {cacheTtl: 600, cacheEverything: true}} as RequestInit);
    if (!response.ok) return null;
    const packages = ((await response.json()) as Record<string, unknown>)[locale];
    return Array.isArray(packages) && packages.length ? {page: offerPage(locale), packages: packages as OfferPackage[]} : null;
  } catch {
    return null;
  }
}

export const studio = {
  name: "One Good Engineer & Co.",
  who: "A one-person software studio run by Krystian Gwizdała in Kraków, Poland. Works remotely in English and Polish.",
  otherServices: [
    {name: "Whole product delivery", url: `${SITE}/en/`},
    {name: "Company websites and online shops, for Poland", url: `${SITE}/en/websites/`},
    {name: "Private AI and knowledge assistants", url: `${SITE}/en/private-ai/`},
    {name: "Process automation, in Polish", url: `${SITE}/automatyzacje/`},
  ],
  proof: [
    {name: "Agent Rynku, a public MCP server with Warsaw Stock Exchange data", url: "https://agentrynku.pl/mcp"},
    {name: "Let Agents In, agent-readiness measurements of developer tools", url: "https://letagentsin.com/report"},
  ],
  limits: ["Directory approval is the platform's decision.", "No traffic figure is promised."],
  contact: "kontakt@onegoodengineer.pl",
};

/** Details travel in the fragment, which browsers do not send to the web server. */
export function enquiryLink(locale: Locale, details: {package?: string; product?: string; question?: string}): string {
  const fields = new URLSearchParams();
  for (const [key, value] of Object.entries(details)) if (value) fields.set(key, value);
  return `${SITE}${pages[locale]}?utm_source=mcp&utm_medium=assistant#${locale === "pl" ? "kontakt" : "contact"}?${fields}`;
}
