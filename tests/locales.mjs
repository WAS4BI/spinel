// Checks every _locales/<code>/messages.json: Web Store length limits, no missing or empty
// keys, same placeholders as English.   cd tests && node locales.mjs
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "_locales");
const LIM = { extName: 75, extDescription: 132, extShortName: 12 };
const en = JSON.parse(readFileSync(path.join(dir, "en", "messages.json"), "utf8"));
let bad = 0;
console.log("locale  name  desc  short  keys");
for (const code of readdirSync(dir)) {
  const m = JSON.parse(readFileSync(path.join(dir, code, "messages.json"), "utf8"));
  const len = (k) => [...m[k].message].length;
  const row = Object.keys(LIM).map((k) => { const n = len(k); if (n > LIM[k]) bad++; return String(n).padStart(4) + (n > LIM[k] ? "!" : " "); });
  for (const k of Object.keys(en)) {
    if (!m[k] || !m[k].message.trim()) { console.log(code, "missing/empty", k); bad++; }
    const ph = (s) => (s.match(/\$[A-Z]+\$/g) || []).sort().join();
    if (m[k] && ph(m[k].message) !== ph(en[k].message)) { console.log(code, "placeholder mismatch", k); bad++; }
  }
  console.log(code.padEnd(7), row.join("  "), Object.keys(m).length);
}
console.log("limits: name<=75 desc<=132 short<=12;", bad ? `${bad} PROBLEMS` : "all OK");
process.exit(bad ? 1 : 0);
