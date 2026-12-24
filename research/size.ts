// How much text a client has to give the model before the first question: name, description and input schema of every tool.
// Handshake and tools/list only. Usage: node research/size.ts <survey output dir>
import {readFile, writeFile} from "node:fs/promises";
import {inspectServer} from "../src/remote.ts";

const out = process.argv[2];
const {results} = JSON.parse(await readFile(`${out}/results.json`, "utf8"));
const queue = results.filter((entry: any) => entry.outcome === "listed");
const asked = queue.length;
const rows: {name: string; tools: number; characters: number; schema: number; complete: boolean}[] = [];
await Promise.all(Array.from({length: 40}, async () => {
  for (let entry = queue.shift(); entry; entry = queue.shift()) {
    const server = await inspectServer(new URL(entry.url));
    if (server.status !== "listed" || !server.tools.length) continue;
    const size = (value: unknown) => JSON.stringify(value)?.length ?? 0;
    rows.push({
      name: entry.name, tools: server.tools.length, complete: server.complete,
      characters: server.tools.reduce((sum, {name, description, inputSchema}: any) => sum + size({name, description, inputSchema}), 0),
      schema: server.tools.reduce((sum, {inputSchema}: any) => sum + size(inputSchema), 0),
    });
  }
}));
await writeFile(`${out}/size.json`, JSON.stringify({date: new Date().toISOString().slice(0, 10), rows}));

const quantile = (values: number[], share: number) => [...values].sort((a, b) => a - b)[Math.floor(share * (values.length - 1))];
const show = (label: string, group: typeof rows) => {
  const characters = group.map((row) => row.characters);
  console.log(label.padEnd(12), String(group.length).padStart(4), ...[0.25, 0.5, 0.75, 0.9, 1].map((share) => String(quantile(characters, share)).padStart(8)));
};
console.log(`asked ${asked}, listed ${rows.length}, incomplete ${rows.filter((row) => !row.complete).length}`);
console.log("characters, quartiles, 90th percentile, maximum");
show("all", rows);
show("1-5 tools", rows.filter((row) => row.tools <= 5));
show("6-15", rows.filter((row) => row.tools > 5 && row.tools <= 15));
show("16+", rows.filter((row) => row.tools > 15));
console.log("median tools", quantile(rows.map((row) => row.tools), 0.5), "median per tool", quantile(rows.map((row) => row.characters / row.tools), 0.5).toFixed(0), "schema share", (rows.reduce((sum, row) => sum + row.schema, 0) / rows.reduce((sum, row) => sum + row.characters, 0)).toFixed(2));
for (const limit of [40_000, 80_000, 200_000]) console.log(`over ${limit}`, rows.filter((row) => row.characters > limit).length);
