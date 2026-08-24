import * as path from "path";
import * as vscode from "vscode";
import { AgentTool } from "../agentTypes";
import {
  getDisplayPath,
  resolveWorkspaceFile,
  validateWorkspaceRelativePath,
} from "./workspaceReadTools";

const MAX_HTML_CHARS = 1_000_000;
const MAX_ASSETS = 80;
const LOCAL_ASSET_PATTERN =
  /\b(?<attribute>src|href)\s*=\s*(?<quote>["'])(?<value>[^"']+)\k<quote>/gi;

export interface BrowserPreviewHost {
  readFile(filePath: string): Promise<{
    displayPath: string;
    text: string;
  }>;
  fileExists(filePath: string): Promise<boolean>;
  openHtmlPreview?(request: {
    path: string;
    html: string;
    assets: BrowserPreviewAsset[];
  }): Promise<void>;
}

export interface BrowserPreviewAsset {
  attribute: "src" | "href";
  value: string;
  path: string;
  exists: boolean;
}

export function createBrowserTools(
  host: BrowserPreviewHost = createVsCodeBrowserPreviewHost(),
): AgentTool[] {
  return [createBrowserPreviewTool(host)];
}

function createBrowserPreviewTool(host: BrowserPreviewHost): AgentTool {
  return {
    name: "browser.preview",
    description:
      "Preview a workspace HTML file through Nav's VS Code webview and check that local linked CSS/JS/image assets exist. Use this after creating or editing static frontend pages.",
    risk: "read",
    effects: {
      files: "read",
      verification: true,
    },
    approvalPolicy: "auto",
    idempotent: true,
    concurrency: "exclusive",
    observationKind: "preview",
    inputSchema: {
      type: "object",
      required: ["path"],
      properties: {
        path: {
          type: "string",
          description: "Workspace-relative HTML file to preview.",
        },
        open: {
          type: "boolean",
          default: true,
          description:
            "Open a VS Code webview preview when the host supports it.",
        },
      },
      additionalProperties: false,
    },
    getActivity: (input) => {
      const parsed = getObjectInput(input);
      const filePath = getOptionalString(parsed, "path");

      return {
        kind: "validation",
        label: filePath
          ? `Abrindo preview de ${filePath}...`
          : "Abrindo preview HTML...",
      };
    },
    execute: async (input, context) => {
      const parsed = getObjectInput(input);
      const filePath = validateHtmlPath(getRequiredString(parsed, "path"));
      const open = getOptionalBoolean(parsed, "open", true);
      const file = await host.readFile(filePath);

      if (file.text.includes("\u0000")) {
        throw new Error(`Cannot preview binary file as HTML: ${filePath}.`);
      }

      if (file.text.length > MAX_HTML_CHARS) {
        throw new Error(
          `HTML preview exceeds the ${MAX_HTML_CHARS}-character safety limit: ${filePath}.`,
        );
      }

      const assets = await collectAssets(file.displayPath, file.text, host);
      const missingAssets = assets.filter((asset) => !asset.exists);

      if (open && host.openHtmlPreview) {
        await host.openHtmlPreview({
          path: file.displayPath,
          html: file.text,
          assets,
        });
      }

      return {
        content: formatPreviewResult(file.displayPath, assets, open, missingAssets),
        isError: missingAssets.length ? true : undefined,
        metadata: {
          path: file.displayPath,
          opened: Boolean(open && host.openHtmlPreview),
          assetCount: assets.length,
          missingAssets: missingAssets.map((asset) => asset.path),
        },
      };
    },
  };
}

export function createVsCodeBrowserPreviewHost(): BrowserPreviewHost {
  return {
    readFile: async (filePath) => {
      const uri = await resolveWorkspaceFile(filePath);
      const document = await vscode.workspace.openTextDocument(uri);

      return {
        displayPath: getDisplayPath(uri),
        text: document.getText(),
      };
    },
    fileExists: async (filePath) => {
      try {
        await resolveWorkspaceFile(filePath);
        return true;
      } catch {
        return false;
      }
    },
    openHtmlPreview: async ({ path: filePath, html, assets }) => {
      const panel = vscode.window.createWebviewPanel(
        "nav.browserPreview",
        `Nav Preview: ${path.posix.basename(filePath)}`,
        vscode.ViewColumn.Beside,
        {
          enableScripts: true,
          localResourceRoots: vscode.workspace.workspaceFolders?.map(
            (folder) => folder.uri,
          ),
        },
      );

      panel.webview.html = buildPreviewHtml(
        html,
        panel.webview,
        filePath,
        assets,
      );
    },
  };
}

async function collectAssets(
  htmlPath: string,
  html: string,
  host: BrowserPreviewHost,
): Promise<BrowserPreviewAsset[]> {
  const assets: BrowserPreviewAsset[] = [];
  const seen = new Set<string>();
  const htmlDirectory = path.posix.dirname(htmlPath);

  for (const match of html.matchAll(LOCAL_ASSET_PATTERN)) {
    const groups = match.groups as
      | { attribute?: string; value?: string }
      | undefined;
    const attribute = groups?.attribute?.toLowerCase();
    const value = groups?.value?.trim();

    if (
      (attribute !== "src" && attribute !== "href") ||
      !value ||
      !isLocalAssetReference(value)
    ) {
      continue;
    }

    const assetPath = resolveAssetPath(htmlDirectory, value);
    const key = `${attribute}:${assetPath}`;

    if (seen.has(key)) {
      continue;
    }

    seen.add(key);

    assets.push({
      attribute,
      value,
      path: assetPath,
      exists: await host.fileExists(assetPath),
    });

    if (assets.length >= MAX_ASSETS) {
      break;
    }
  }

  return assets;
}

function buildPreviewHtml(
  html: string,
  webview: vscode.Webview,
  htmlPath: string,
  assets: BrowserPreviewAsset[],
): string {
  const assetMap = new Map(
    assets
      .filter((asset) => asset.exists)
      .map((asset) => [asset.value, asset.path]),
  );
  const rewritten = html.replace(
    LOCAL_ASSET_PATTERN,
    (source: string, attribute: string, quote: string, value: string) => {
      const assetPath = assetMap.get(value);

      if (!assetPath) {
        return source;
      }

      const uri = resolvePreviewAssetUri(assetPath);
      return `${attribute}=${quote}${webview.asWebviewUri(uri).toString()}${quote}`;
    },
  );
  const csp = [
    "default-src 'none'",
    `img-src ${webview.cspSource} data: blob:`,
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `script-src ${webview.cspSource} 'unsafe-inline'`,
    `font-src ${webview.cspSource} data:`,
  ].join("; ");
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="${escapeHtmlAttribute(csp)}">`;
  const baseMeta = `<meta data-nav-preview-path="${escapeHtmlAttribute(htmlPath)}">`;

  if (/<head[^>]*>/i.test(rewritten)) {
    return rewritten.replace(/<head[^>]*>/i, (head) => `${head}\n${cspMeta}\n${baseMeta}`);
  }

  return `<!doctype html><html><head>${cspMeta}${baseMeta}</head><body>${rewritten}</body></html>`;
}

function resolvePreviewAssetUri(assetPath: string): vscode.Uri {
  const normalized = validateWorkspaceRelativePath(assetPath);
  const folders = vscode.workspace.workspaceFolders ?? [];
  let folder = folders[0];
  let relativePath = normalized;

  for (const candidate of folders) {
    if (normalized.startsWith(`${candidate.name}/`)) {
      folder = candidate;
      relativePath = normalized.slice(candidate.name.length + 1);
      break;
    }
  }

  if (!folder) {
    throw new Error("Open a workspace before previewing HTML.");
  }

  return vscode.Uri.joinPath(folder.uri, ...relativePath.split("/"));
}

function formatPreviewResult(
  filePath: string,
  assets: BrowserPreviewAsset[],
  open: boolean,
  missingAssets: BrowserPreviewAsset[],
): string {
  const lines = [
    `Preview checked ${filePath}.`,
    open ? "Preview webview opened when supported." : "Preview open skipped.",
    `Local assets checked: ${assets.length}.`,
  ];

  if (missingAssets.length) {
    lines.push(
      `Missing local asset(s): ${missingAssets
        .map((asset) => asset.path)
        .join(", ")}`,
    );
  } else {
    lines.push("No missing local assets were found.");
  }

  return lines.join("\n");
}

function validateHtmlPath(filePath: string): string {
  const normalized = validateWorkspaceRelativePath(filePath);

  if (!/\.(?:html|htm)$/i.test(normalized)) {
    throw new Error("browser.preview requires an .html or .htm file.");
  }

  return normalized;
}

function isLocalAssetReference(value: string): boolean {
  return !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(value);
}

function resolveAssetPath(htmlDirectory: string, reference: string): string {
  const withoutHash = reference.split("#", 1)[0].split("?", 1)[0];
  const relative = withoutHash.startsWith("/")
    ? withoutHash.slice(1)
    : path.posix.join(htmlDirectory === "." ? "" : htmlDirectory, withoutHash);

  return validateWorkspaceRelativePath(path.posix.normalize(relative));
}

function getObjectInput(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("browser.preview input must be an object.");
  }

  return input as Record<string, unknown>;
}

function getRequiredString(
  input: Record<string, unknown>,
  key: string,
): string {
  const value = input[key];

  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`browser.preview requires string field: ${key}.`);
  }

  return value.trim();
}

function getOptionalString(
  input: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = input[key];

  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "string") {
    throw new Error(`browser.preview field ${key} must be a string.`);
  }

  return value.trim() || undefined;
}

function getOptionalBoolean(
  input: Record<string, unknown>,
  key: string,
  fallback: boolean,
): boolean {
  const value = input[key];

  if (value === undefined) {
    return fallback;
  }

  if (typeof value !== "boolean") {
    throw new Error(`browser.preview field ${key} must be a boolean.`);
  }

  return value;
}

function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");
}
