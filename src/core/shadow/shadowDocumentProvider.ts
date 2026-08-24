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

  async openDraft(draft: ShadowCodeDraft, runId: string): Promise<vscode.Uri[]> {
    const uris = draft.files.map((file, index) =>
      this.prepareDocument(file, runId, index)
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

    for (const uri of uris) {
      const document = await vscode.workspace.openTextDocument(uri);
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
    runId: string,
    index: number,
  ): vscode.Uri {
    const safePath = file.path.replace(/\\/g, "/");
    const extension = path.posix.extname(safePath);
    const basename = path.posix.basename(safePath, extension);
    const shadowName = `${basename || "draft"}.shadow${extension || ".txt"}`;
    const uri = vscode.Uri.from({
      scheme: SHADOW_SCHEME,
      authority: "draft",
      path: `/${sanitizePathSegment(runId)}/${String(index + 1).padStart(2, "0")}-${shadowName}`,
      query: `source=${encodeURIComponent(safePath)}`,
    });
    const content = `${file.content.trimEnd()}\n`;

    this.documents.set(uri.toString(), content);
    this.emitter.fire(uri);
    return uri;
  }
}

function sanitizePathSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9_.-]/g, "-").slice(0, 80) || "shadow";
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
