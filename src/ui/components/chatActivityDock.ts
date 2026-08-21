export function renderChatActivityDock(): string {
  return `
        <section
            id="chat-activity-dock"
            class="chat-activity-dock"
            aria-label="Current Nav activity"
            aria-live="polite"
            hidden
        ></section>
    `;
}

