import * as path from "path";
import * as vscode from "vscode";
import { ShadowCodeDraft, ShadowCodeFile } from "./shadowRunner";

const SHADOW_SCHEME = "nav-shadow";

export class ShadowDocumentProvider implements vscode.TextDocumentContentProvider, vscode.Disposable {
  private readonly documents = new Map<string, string>();
  private readonly emitter = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.emitter.event;

  register(context: vscode.ExtensionContext): void {
    context.subscriptions.push(
      vscode.workspace.registerTextDocumentContentProvider(SHADOW_SCHEME, this),
      this,
    );
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.documents.get(uri.toString()) ??
      "Shadow draft is no longer available.";
  }

  async openDraft(draft: ShadowCodeDraft, _runId: string): Promise<vscode.Uri[]> {
    const uris = draft.files.map((file, index) =>
      this.prepareDocument(file, index)
    );
    const anchor = getShadowAnchorEditor();
    let targetColumn: vscode.ViewColumn | undefined;

    if (anchor?.viewColumn) {
      await vscode.window.showTextDocument(anchor.document, {
        viewColumn: anchor.viewColumn,
        preview: false,
        preserveFocus: false,
      });
    }

    for (const [index, uri] of uris.entries()) {
      const document = await vscode.workspace.openTextDocument(uri);
      await setShadowDocumentLanguage(document, draft.files[index]);
      const editor = await vscode.window.showTextDocument(document, {
        viewColumn: targetColumn ?? vscode.ViewColumn.Beside,
        preview: false,
        preserveFocus: false,
      });
      targetColumn = editor.viewColumn;
    }

    return uris;
  }

  dispose(): void {
    this.documents.clear();
    this.emitter.dispose();
  }

  private prepareDocument(
    file: ShadowCodeFile,
    index: number,
  ): vscode.Uri {
    const uri = vscode.Uri.from({
      scheme: SHADOW_SCHEME,
      authority: "draft",
      path: `/current/${String(index + 1).padStart(2, "0")}-shadow-draft`,
    });
    const content = `${file.content.trimEnd()}\n`;

    this.documents.set(uri.toString(), content);
    this.emitter.fire(uri);
    return uri;
  }
}

async function setShadowDocumentLanguage(
  document: vscode.TextDocument,
  file: ShadowCodeFile,
): Promise<void> {
  const languageId = getLanguageId(file);

  if (!languageId || document.languageId === languageId) {
    return;
  }

  try {
    await vscode.languages.setTextDocumentLanguage(document, languageId);
  } catch {
    // Language hints are best-effort for virtual read-only drafts.
  }
}

function getLanguageId(file: ShadowCodeFile): string | undefined {
  const language = file.language?.trim();

  if (language) {
    return normalizeLanguageId(language);
  }

  const extension = path.posix.extname(file.path.replace(/\\/g, "/")).toLowerCase();

  switch (extension) {
    case ".ts":
      return "typescript";
    case ".tsx":
      return "typescriptreact";
    case ".js":
      return "javascript";
    case ".jsx":
      return "javascriptreact";
    case ".json":
      return "json";
    case ".css":
      return "css";
    case ".html":
      return "html";
    case ".md":
      return "markdown";
    default:
      return undefined;
  }
}

function normalizeLanguageId(language: string): string {
  const normalized = language.toLowerCase();

  switch (normalized) {
    case "ts":
    case "typescript":
      return "typescript";
    case "tsx":
    case "typescriptreact":
      return "typescriptreact";
    case "js":
    case "javascript":
      return "javascript";
    case "jsx":
    case "javascriptreact":
      return "javascriptreact";
    default:
      return normalized;
  }
}

function getShadowAnchorEditor(): vscode.TextEditor | undefined {
  const active = vscode.window.activeTextEditor;

  if (active && active.document.uri.scheme !== SHADOW_SCHEME) {
    return active;
  }

  return vscode.window.visibleTextEditors.find(
    (editor) => editor.document.uri.scheme !== SHADOW_SCHEME,
  );
}
