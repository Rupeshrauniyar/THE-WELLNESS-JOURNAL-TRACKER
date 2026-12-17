import { runMetaSync } from "../lib/meta-sync";

async function main() {
  const result = await runMetaSync("manual");
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
}

void main();
