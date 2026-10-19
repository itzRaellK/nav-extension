/** Coordinates are relative to the webview viewport, as with getBoundingClientRect(). */
export function getPopoverPosition(
  anchor: { left: number; right: number; top: number; bottom: number },
  popover: { width: number; height: number },
  viewport: { width: number; height: number },
  alignment: "start" | "end" = "start",
): { left: number; top: number; maxWidth: number; maxHeight: number } {
  const margin = 8;
  const gap = 6;
  const maxWidth = Math.max(0, viewport.width - margin * 2);
  const width = Math.min(popover.width, maxWidth);
  const above = Math.max(0, anchor.top - gap - margin);
  const below = Math.max(0, viewport.height - anchor.bottom - gap - margin);
  const opensAbove = popover.height <= above || above >= below;
  const height = Math.min(popover.height, opensAbove ? above : below);
  const preferredLeft = alignment === "end" ? anchor.right - width : anchor.left;

  return {
    left: Math.max(margin, Math.min(preferredLeft, viewport.width - margin - width)),
    top: opensAbove ? anchor.top - gap - height : anchor.bottom + gap,
    maxWidth,
    maxHeight: height,
  };
}
