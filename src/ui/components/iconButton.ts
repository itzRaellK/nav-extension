import { title } from "process";

export interface IconButtonProps {
  id: string;
  title: string;
  icon: string;
}

export function renderIconButton({ id, title, icon }: IconButtonProps): string {
  return `
        <button
            id="${id}"
            class="icon-button"
            type="button"
            title="${title}"
            aria-label="${title}"
        >
        ${icon}
        </button>
    `;
}
