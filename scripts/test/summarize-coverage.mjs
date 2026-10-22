// Prints line coverage for project code only, overall and by domain.
//
// The c8 report that `vscode-test --coverage` writes also counts the
// node_modules sources mapped from the bundled dist/extension.js (mostly the
// openai SDK), and its filters run before source maps are applied, so they
// cannot drop them. This reads coverage-summary.json and keeps src/ only.
// Source files that no test loads are absent from the report; they are added
// as uncovered, counting their non-blank lines.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const RUNTIME_DECLARATION =
  /^\s*(export\s+)?(default\s+)?(async\s+)?(const|let|var|function|class|enum)\b/m;
const summaryPath = process.argv[2] ?? "artifacts/coverage/coverage-summary.json";
const summary = JSON.parse(readFileSync(summaryPath, "utf8"));

const domains = new Map();
const files = [];
let totalLines = 0;
let coveredLines = 0;
let totalFunctions = 0;
let coveredFunctions = 0;

for (const [file, entry] of Object.entries(summary)) {
  if (file === "total") {
    continue;
  }
  const normalized = file.split(path.sep).join("/").split("\\").join("/");
  const match = normalized.match(/\/src\/(.*)$/);
  if (!match || normalized.includes("/node_modules/") || match[1].startsWith("test/")) {
    continue;
  }
  const relative = match[1];
  const domain = domainOf(relative);
  const bucket = domains.get(domain) ?? { total: 0, covered: 0 };
  bucket.total += entry.lines.total;
  bucket.covered += entry.lines.covered;
  domains.set(domain, bucket);
  totalLines += entry.lines.total;
  coveredLines += entry.lines.covered;
  totalFunctions += entry.functions.total;
  coveredFunctions += entry.functions.covered;
  files.push({ relative, lines: entry.lines.total, pct: entry.lines.pct });
}

const loaded = new Set(files.map((file) => file.relative));
const unloaded = listSourceFiles("src")
  .filter((relative) => !relative.startsWith("test/") && !loaded.has(relative))
  .map((relative) => {
    const content = readFileSync(path.join("src", relative), "utf8");
    return {
      relative,
      // Type-only files compile to nothing; there is no code to cover.
      hasRuntimeCode: RUNTIME_DECLARATION.test(content),
      lines: content.split(/\r?\n/).filter((line) => line.trim()).length,
    };
  })
  .filter((file) => file.hasRuntimeCode && file.lines > 0);
for (const file of unloaded) {
  const domain = domainOf(file.relative);
  const bucket = domains.get(domain) ?? { total: 0, covered: 0 };
  bucket.total += file.lines;
  domains.set(domain, bucket);
  totalLines += file.lines;
  files.push({ relative: file.relative, lines: file.lines, pct: 0 });
}

console.log(
  `Project lines ${percent(coveredLines, totalLines)} of ${totalLines}, ` +
    `functions ${percent(coveredFunctions, totalFunctions)} (loaded files), ` +
    `${files.length} files, ${unloaded.length} not loaded by any test`,
);
console.log("");
for (const [domain, bucket] of [...domains].sort(([a], [b]) => a.localeCompare(b))) {
  console.log(
    `${domain.padEnd(24)} ${String(bucket.total).padStart(6)}  ${percent(bucket.covered, bucket.total)}`,
  );
}
console.log("");
console.log("Lowest-covered files over 80 lines (webview scripts and styles excluded):");
for (const file of files
  .filter((entry) =>
    entry.lines > 80 &&
    !entry.relative.startsWith("ui/scripts/") &&
    !entry.relative.startsWith("ui/styles/")
  )
  .sort((a, b) => a.pct - b.pct)
  .slice(0, 12)) {
  console.log(`  ${file.relative.padEnd(48)} ${String(file.lines).padStart(5)}  ${file.pct}%`);
}

function listSourceFiles(root, prefix = "") {
  return readdirSync(path.join(root, prefix), { withFileTypes: true }).flatMap((entry) => {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      return listSourceFiles(root, relative);
    }
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts") ? [relative] : [];
  });
}

function domainOf(relative) {
  if (relative.startsWith("core/agent/tools/")) {
    return "core/agent/tools";
  }
  const parts = relative.split("/");
  if (parts[0] === "core") {
    return parts.length > 2 ? `core/${parts[1]}` : "core (root files)";
  }
  return parts.length > 1 ? parts[0] : "(root files)";
}

function percent(covered, total) {
  return total ? `${((100 * covered) / total).toFixed(1)}%` : "n/a";
}
