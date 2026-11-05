import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Benchmarks read provider keys from the real VS Code profile, so each
 * throwaway workspace leaves a NavBrain index in the real global storage.
 * Only folders whose recorded sources sit under artifacts/ are removed.
 */
export function cleanBenchmarkStorage(
  storageRoot = getDefaultStorageRoot(),
) {
  if (!existsSync(storageRoot)) {
    return { removed: 0, kept: 0 };
  }

  let removed = 0;
  let kept = 0;
  for (const name of readdirSync(storageRoot)) {
    if (!name.startsWith("workspace-")) {
      continue;
    }
    const directory = path.join(storageRoot, name);
    if (isBenchmarkDirectory(directory)) {
      rmSync(directory, { recursive: true, force: true });
      removed += 1;
    } else {
      kept += 1;
    }
  }
  return { removed, kept };
}

export function registerBenchmarkStorageCleanup() {
  process.once("exit", () => {
    try {
      cleanBenchmarkStorage();
    } catch {
      // A failed cleanup must not change the benchmark's own exit status.
    }
  });
}

function isBenchmarkDirectory(directory) {
  for (const file of ["navbrain-sources.json", "navbrain-index.json"]) {
    const uri = readFirstUri(path.join(directory, file));
    if (uri) {
      return decodeURIComponent(uri).includes("/artifacts/");
    }
  }
  return false;
}

function readFirstUri(file) {
  try {
    return readFileSync(file, "utf8").match(/file:\/\/\/[^"]+/)?.[0];
  } catch {
    return undefined;
  }
}

function getDefaultStorageRoot() {
  const userData = process.platform === "win32"
    ? path.join(process.env.APPDATA ?? "", "Code", "User")
    : process.platform === "darwin"
    ? path.join(os.homedir(), "Library", "Application Support", "Code", "User")
    : path.join(os.homedir(), ".config", "Code", "User");
  return path.join(
    userData,
    "globalStorage",
    "nav.nav",
    "navbrain",
    "workspaces",
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(cleanBenchmarkStorage()));
}
