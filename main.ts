import { readFileSync, writeFileSync, readdirSync } from "node:fs";

// Fastest nested JSON flattener to dotted CSV.
// Reads the sole /input/<id>.in file (falling back to stdin for local use),
// writes /output/<id>.out (or stdout). Nested plain objects flatten with
// "."-joined keys, arrays stay compact JSON, null/missing cells are empty,
// columns are every dotted name seen, sorted in JS default string order,
// and fields are quoted exactly when they hold a comma, quote, LF or CR.

const NEEDS_QUOTE = /[",\n\r]/;

function escapeField(s: string): string {
  if (!NEEDS_QUOTE.test(s)) return s;
  // Only pay for the quote-doubling pass when a quote is actually present;
  // comma/LF/CR-only fields (the common quoted case) skip it.
  return '"' + (s.includes('"') ? s.replaceAll('"', '""') : s) + '"';
}

let inputName: string | undefined;
try {
  const names = readdirSync("/input");
  inputName = names.find((n) => n.endsWith(".in")) ?? names[0];
} catch {
  inputName = undefined;
}

const text = inputName
  ? readFileSync("/input/" + inputName, "utf8")
  : readFileSync(0, "utf8");

const rows: Record<string, unknown>[] = JSON.parse(text);

// Single flattening pass. Every leaf cell is formatted and CSV-escaped once
// and appended to flat key/value arrays; rowStarts marks each row's slice,
// so no per-row objects or pair arrays are allocated. Column names are
// collected in a prototype-free dictionary, so keys like "__proto__" and
// "constructor" behave as ordinary names.
const keys: string[] = [];
const vals: string[] = [];
const rowStarts: number[] = new Array(rows.length + 1);
const seen: Record<string, number> = Object.create(null);
const columns: string[] = [];

function walk(obj: Record<string, unknown>, prefix: string): void {
  const ks = Object.keys(obj);
  for (let i = 0; i < ks.length; i++) {
    const k = ks[i];
    const v = obj[k];
    const name = prefix === "" ? k : prefix + k;
    if (v !== null && typeof v === "object") {
      if (Array.isArray(v)) {
        keys.push(name);
        vals.push(escapeField(JSON.stringify(v)));
        if (seen[name] === undefined) {
          seen[name] = 1;
          columns.push(name);
        }
      } else {
        walk(v as Record<string, unknown>, name + ".");
      }
    } else {
      keys.push(name);
      vals.push(
        v === null ? "" : typeof v === "string" ? escapeField(v) : "" + v,
      );
      if (seen[name] === undefined) {
        seen[name] = 1;
        columns.push(name);
      }
    }
  }
}

for (let r = 0; r < rows.length; r++) {
  rowStarts[r] = keys.length;
  walk(rows[r], "");
}
rowStarts[rows.length] = keys.length;

// Default sort is UTF-16 code-unit order over the whole dotted name,
// which is exactly the required header order.
columns.sort();
const colIndex: Record<string, number> = Object.create(null);
for (let i = 0; i < columns.length; i++) colIndex[columns[i]] = i;

const lines: string[] = new Array(rows.length + 1);
lines[0] = columns.map(escapeField).join(",");

const nCols = columns.length;
// One reusable dense row buffer: assign this row's present cells, join,
// then clear only those slots. Wide sparse tables avoid a fresh
// nCols-sized allocation and fill for every row.
const cells: string[] = new Array(nCols).fill("");
for (let r = 0; r < rows.length; r++) {
  const start = rowStarts[r];
  const end = rowStarts[r + 1];
  for (let j = start; j < end; j++) {
    cells[colIndex[keys[j]]] = vals[j];
  }
  lines[r + 1] = cells.join(",");
  for (let j = start; j < end; j++) {
    cells[colIndex[keys[j]]] = "";
  }
}

const out = lines.join("\n") + "\n";
if (inputName) {
  writeFileSync("/output/" + inputName.replace(/\.in$/, ".out"), out);
} else {
  process.stdout.write(out);
}
