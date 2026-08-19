import * as vscode from "vscode";
import { renderChatStyles } from "./styles/chatStyles";
import { renderChatInput } from "./components/chatInput";
import { renderChatInputScript } from "./scripts/chatInputScript";

export class ChatViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = "nextdev.chatView";

  constructor(private readonly extensionUri: vscode.Uri) {}

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    const webview = webviewView.webview;

    webview.options = {
      enableScripts: true,
      localResourceRoots: [this.extensionUri],
    };

    const codiconsUri = webview.asWebviewUri(
      vscode.Uri.joinPath(
        this.extensionUri,
        "node_modules",
        "@vscode",
        "codicons",
        "dist",
        "codicon.css",
      ),
    );

    webview.html = this.getHtml(webview, codiconsUri);
  }

  private getHtml(webview: vscode.Webview, codiconsUri: vscode.Uri): string {
    return `
      <!DOCTYPE html>
      <html lang="en">
        <head>
          <meta
            http-equiv="Content-Security-Policy"
            content="default-src 'none'; font-src ${webview.cspSource}; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'unsafe-inline';"
          />

          <link
            href="${codiconsUri}"
            rel="stylesheet"
          />

          ${renderChatStyles()}
        </head>

        <body>
          ${renderChatInput()}
          
          ${renderChatInputScript()}
        </body>
      </html>
    `;
  }
}
