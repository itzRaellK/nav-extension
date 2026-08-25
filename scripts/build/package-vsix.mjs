import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const packageJson = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const outputDir = path.join(root, "artifacts", "vsix");
const outputFile = path.join(outputDir, `${packageJson.name}-${packageJson.version}.vsix`);
const vsceCli = path.join(root, "node_modules", "@vscode", "vsce", "vsce");

mkdirSync(outputDir, { recursive: true });
execFileSync(process.execPath, [vsceCli, "package", "--out", outputFile], { stdio: "inherit" });
