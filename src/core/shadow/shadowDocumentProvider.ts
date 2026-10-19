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

  updateDraft(draft: ShadowCodeDraft): Array<{ file: ShadowCodeFile; uri: vscode.Uri }> {
    const files = draft.files;
    const previousUris = [...this.documents.keys()].map((key) => vscode.Uri.parse(key));
    this.documents.clear();
    const uris = files.map((file, index) =>
      this.prepareDocument(file, index)
    );
    for (const uri of previousUris) {
      this.emitter.fire(uri);
    }
    return uris.map((uri, index) => ({ uri, file: files[index]! }));
  }

  async openDraft(draft: ShadowCodeDraft, _runId: string): Promise<vscode.Uri[]> {
    const documents = this.updateDraft(draft);
    const uris = documents.map((document) => document.uri);
    const existingShadowColumn = getExistingShadowViewColumn(uris);
    const anchor = getShadowAnchorEditor();
    let targetColumn: vscode.ViewColumn | undefined = existingShadowColumn;

    if (!targetColumn && anchor?.viewColumn) {
      await vscode.window.showTextDocument(anchor.document, {
        viewColumn: anchor.viewColumn,
        preview: false,
        preserveFocus: false,
      });
    }

    for (const [index, uri] of uris.entries()) {
      const document = await vscode.workspace.openTextDocument(uri);
      await setShadowDocumentLanguage(document, documents[index]!.file);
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
      path: `/current/${String(index + 1).padStart(2, "0")}-${path.posix.basename(file.path)}`,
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
    case ".h":
    case ".hpp":
    case ".hxx":
    case ".cpp":
    case ".cc":
    case ".cxx":
      return "cpp";
    case ".c":
      return "c";
    case ".py":
      return "python";
    case ".sql":
      return "sql";
    case ".cs":
      return "csharp";
    case ".rs":
      return "rust";
    case ".go":
      return "go";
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
    case "c++":
    case "h":
    case "hpp":
      return "cpp";
    case "py":
      return "python";
    case "cs":
    case "c#":
      return "csharp";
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

function getExistingShadowViewColumn(
  uris: readonly vscode.Uri[],
): vscode.ViewColumn | undefined {
  const visibleShadowEditor = vscode.window.visibleTextEditors.find((editor) =>
    editor.document.uri.scheme === SHADOW_SCHEME
  );

  if (visibleShadowEditor?.viewColumn) {
    return visibleShadowEditor.viewColumn;
  }

  return vscode.window.tabGroups.all.find((group) =>
    group.tabs.some((tab) => isCurrentShadowTab(tab, uris))
  )?.viewColumn;
}

function isCurrentShadowTab(
  tab: vscode.Tab,
  uris: readonly vscode.Uri[],
): boolean {
  return tab.input instanceof vscode.TabInputText &&
    isCurrentShadowUri(tab.input.uri, uris);
}

function isCurrentShadowUri(
  uri: vscode.Uri,
  uris: readonly vscode.Uri[],
): boolean {
  return uri.scheme === SHADOW_SCHEME &&
    uris.some((shadowUri) => shadowUri.toString() === uri.toString());
}
