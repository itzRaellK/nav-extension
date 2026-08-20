export function renderChatInputScript(): string {
  return `
        <script>
            const vscode = acquireVsCodeApi();

            const textarea = document.getElementById('chat-message');
            const sendButton = document.getElementById('send-message-button');

            textarea.addEventListener('input', () => {
                textarea.style.height = 'auto';
                textarea.style.height = textarea.scrollHeight + 'px';
            })

            sendButton.addEventListener('click', () => {
                const message = textarea.value.trim();

                if (!message) {
                    return;
                }

                vscode.postMessage({
                    type: 'sendMessage',
                    text: message
                });
            });
        </script>
    `;
}
