# UI experiments

Date: 2026-10-19. Branch: `ui/minimal-chat`.

## Direction

The operator rejected the initial generated mockups as too busy. The Codex and Claude Code screenshots are references for information density and progressive disclosure. The target is a distinctly Nav interface centered on the conversation and composer, with secondary details available on demand. Light and dark should follow the VS Code theme rather than add another permanent control.

## Experiment 01 — private version 0.1.10

- Put live activity in the conversation as one clickable line with the current observable stage and elapsed time. Keep plans, steps and ordinary waits collapsed. Explicit approval requests still expand their actions.
- Preserve a native, initially collapsed details disclosure before each answer after completion, cancellation or failure. Keep metrics, verification, review and undo inside it; indicate failed verification or review findings in the collapsed outcome.
- Keep attachment, mode, model and send controls in the composer. Move runtime preference, autonomy and NavBrain maintenance into the options menu. Keep existing routing, permission and stop behavior.
- Retain the native VS Code title toolbar: new conversation, history and settings. Put the standalone undo command in its overflow menu.
- Use theme colors, quieter surfaces, comfortable prose spacing and fewer highlighted controls. Keep mode/model labels usable in narrow panels.

This first experiment focuses on the chat, composer and activity. A broader Settings Hub redesign is still open. The stable `main` baseline is `9bd6bb0` / version 0.1.9; this experiment is not merged into it.

## Validation

The full suite passed **672 tests** with `npm test -- --code-version 1.139.0`; type checks and lint passed. Regression checks cover activity disclosure, timers, cancellation, receipt ownership, approvals, secondary controls, pending verification/review, late approvals and production-minified script execution. Production packaging passed for `artifacts/vsix/nav-0.1.10.vsix`, and its runtime bundle matches the production build.

Local Chrome headless captures use the actual compiled webview modules with a fixture host, synthetic conversation and simulated VS Code theme variables. They are renderer checks, not an installed-extension interaction or live model run. Captures and layout measurements are stored locally under `artifacts/ui-preview/minimal-01/`. Width checks cover 280, 320, 420 and 720 pixels, including send-button and options-menu bounds; no renderer exceptions were observed.

## Operator checks

1. Install the experiment VSIX and reload VS Code. Compare the installed interface in light and dark themes and at a narrow sidebar width.
2. Send a Shadow request: the current phase should appear in the conversation; click to inspect its steps, then collapse it again. Stop a request and inspect its retained outcome.
3. Open the options menu and confirm runtime/autonomy settings remain understandable. Use a task requiring approval and confirm its actions appear without manually expanding activity.
4. Inspect a completed task with verification/review findings and confirm the collapsed outcome indicates pending work. Check copy, attachments, model selection, history and undo.

Installed usability and visual acceptance remain operator gates. The earlier generated image proposals are not treated as accepted designs.

## Follow-up — popover anchors, private version 0.1.11

Operator screenshots showed both menus opening relative to the composer corner rather than their triggers. Model selection now aligns to the model button's left edge; options align to the ellipsis button's right edge. A shared viewport calculation keeps a six-pixel gap, shifts horizontally only to avoid clipping, and uses the available vertical side with constrained scrolling. Open menus track viewport resizing, control-width changes and composer growth.

Validation: **678 passing** using the cached VS Code 1.139.0 test host. Geometry cases cover ordinary alignment, left/right bounds, opening below a high trigger and constrained height. The actual generated script, including production-minified helpers, exercises both menu anchors. Local Chrome renderer checks passed ten anchor assertions across 280/320/420/720px widths, expanded composer text and a 260px-high viewport, with no renderer exceptions. Evidence: `artifacts/ui-preview/menu-anchors/`. These checks use fixture data; installed-extension visual acceptance still belongs to the operator.

Type checks, lint and production packaging passed for `artifacts/vsix/nav-0.1.11.vsix`. The packaged runtime matches the production bundle.

## Follow-up — consistent input, private version 0.1.12

The operator preferred the conversation's collapsed activity presentation but rejected the composer's mixed shapes and interactions. This iteration preserves the conversation workflow and changes the composer only.

- Footer controls share a 28px height and 6px corner radius; composer and menu surfaces use 8px corners. Attachment chips use the same control family. Send/stop is a rounded rectangle rather than a circle.
- Mode and model use the same dropdown surface and trigger styling. Clicking a selector opens choices without changing its value. A choice is required to update the setting.
- Runtime and permissions use explicit lists inside the existing options panel with a back button. This keeps a single options surface instead of stacking secondary windows. Attach, index, embedding and send remain direct actions.
- Lists support keyboard navigation, Escape and visible selection. Model choices remain remembered per mode; choosing the current runtime preserves the model, and an explicit permission selection survives later model-control refreshes.
- Long model labels shrink within their allocated width to prevent overlap with adjacent controls.

Local Chrome renderer checks cover uniform control dimensions/corners and non-overlap at 280/320/420/720px, eleven anchor cases, explicit selection, keyboard/back navigation, per-mode model memory and light/dark screenshots. Evidence: `artifacts/ui-preview/consistent-input/`. These use fixture data rather than model calls; installed visual acceptance remains open.

The full deterministic suite passed **681 tests** with the cached VS Code 1.139.0 host; types and lint passed. Coverage includes unchanged values when opening selectors, explicit selection, single-panel secondary navigation, per-mode selection and preservation of explicit permissions during model refresh.

Production packaging passed for `artifacts/vsix/nav-0.1.12.vsix`; its runtime matches the production bundle. Operator input acceptance remains open.

## Follow-up — footer shortcuts, private version 0.1.13

The operator requested runtime and permissions in the composer footer as well as in the options menu. Both now have inline selectors beside mode/model, sharing choice definitions, persistence and selection state with the existing options pages. Opening a control does not change its value. Inline menus anchor to their own buttons, close on outside click or Escape, and support the existing keyboard navigation. Only one popup remains open at a time.

The shared 28px control height and corner radius remain. Narrow sidebars show runtime/permission icons with descriptive current-value tooltips; wider panels include short labels. The conversation and collapsed activity presentation are retained.

Local Chrome checks use actual compiled webview modules with fixture data: nineteen anchor assertions, synchronized selection, keyboard focus, outside dismissal, consistent dimensions and non-overlap across 280/320/420/720px. Light/dark captures and measurements: `artifacts/ui-preview/inline-controls/`. Installed visual acceptance remains with the operator.

The full suite passed **683 tests** using VS Code 1.139.0; types/lint passed. Regression checks verify that either entry point updates both menus and the request sent to the host, opening a popup preserves preferences, and only one popup remains open. Production packaging passed for `artifacts/vsix/nav-0.1.13.vsix`, with the packaged runtime matching the build.

## Follow-up — shared composer, private version 0.1.14

The operator rejected the duplicated menus and the remaining ellipsis. The composer now has four selectors rendered through the same button helper and one shared popup, anchored to whichever selector is active. Their rows, hover/focus states, corner radii and keyboard behavior use the same renderer. Selection, model filtering, per-mode model memory and explicit permission persistence are retained. An open model list refreshes in place when host data arrives, preserving keyboard focus when its option remains available.

Both NavBrain actions are direct footer buttons with descriptive tooltips: update index and rebuild embeddings. The ellipsis, nested options pages and duplicate lists have been removed. Responsive sizing keeps controls on one row; narrow widths use icons with current-value tooltips. Conversation and collapsible activity are retained.

Local Chrome fixture checks cover 59 menu anchors across light/dark themes and seven widths (280, 320, 381, 400, 420, 560, 720px), plus resize/composer growth and a short viewport. Checks verify one shared list, consistent geometry, visible non-overlapping controls, keyboard navigation/focus, outside dismissal, live model refresh and both NavBrain action messages. Captures and measurements: `artifacts/ui-preview/shared-composer/`. This validates the local renderer with fixture data; installed visual acceptance remains with the operator.

The full suite passed **683 tests** with the cached VS Code 1.139.0 host, including shared-menu ownership/selection, actual request preferences, live model refresh, per-mode memory, NavBrain routing and the minified production script. Type checks and lint passed.

Production packaging passed for `artifacts/vsix/nav-0.1.14.vsix`. The packaged runtime matches the build; bundle checks confirm the shared popup is present and the ellipsis trigger is absent.
