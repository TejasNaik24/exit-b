import { getGemini } from "../lib/gemini";
import { fail, loadEnv } from "./lib/env";

async function main() {
  loadEnv();
  const models: { id: string; actions: string }[] = [];
  for await (const model of await getGemini().models.list()) {
    if (!model.name) continue;
    models.push({
      id: model.name.replace(/^models\//, ""),
      actions: (model.supportedActions ?? []).join(", "),
    });
  }
  models.sort((a, b) => a.id.localeCompare(b.id));
  const width = Math.max(...models.map((model) => model.id.length));
  for (const { id, actions } of models) console.log(`${id.padEnd(width)}  ${actions}`);
}

main().catch(fail);
