import * as assert from "assert";
import * as path from "path";
import * as vm from "vm";
import { buildSync } from "esbuild";
import { createActivityTimer, formatDurationMs } from "../ui/scripts/activityTiming";
import { renderChatInputScript } from "../ui/scripts/chatInputScript";

suite("Activity duration", () => {
  for (const [value, expected] of [
    [0, "0 sec"],
    [999, "0 sec"],
    [1_999, "1 sec"],
    [59_999, "59 sec"],
    [60_000, "1 min, 0 sec"],
    [201_500, "3 min, 21 sec"],
    [568_500, "9 min, 28 sec"],
    [772_000, "12 min, 52 sec"],
    [3_599_999, "59 min, 59 sec"],
    [3_600_000, "1 h, 0 min, 0 sec"],
    [3_661_000, "1 h, 1 min, 1 sec"],
    [90_061_000, "25 h, 1 min, 1 sec"],
    [-1, "0 sec"],
    [NaN, "n/a"],
    [Infinity, "n/a"],
    [undefined, "n/a"],
  ] as const) {
    test(`formats ${value} as ${expected}`, () => {
      assert.strictEqual(formatDurationMs(value), expected);
    });
  }

  test("measures elapsed time rather than counting ticks and freezes exactly once", () => {
    const clock = fakeClock();
    const samples: number[] = [];
    const timer = createActivityTimer((ms) => samples.push(ms), clock);
    assert.deepStrictEqual(samples, [0]);
    assert.strictEqual(clock.intervals.size, 1);
    clock.advance(772_512); // Simulate a throttled/background webview.
    clock.tick();
    assert.deepStrictEqual(samples, [0, 772_512]);
    const queuedTick = [...clock.intervals.values()][0];
    clock.advance(345);
    assert.strictEqual(timer.stop(), 772_857);
    assert.strictEqual(clock.intervals.size, 0);
    clock.advance(50_000);
    queuedTick();
    assert.strictEqual(timer.stop(), 772_857);
    assert.deepStrictEqual(samples, [0, 772_512, 772_857]);
  });

  test("updates while waiting with no provider/activity events", () => {
    const ui = createWebview();
    ui.start("one");
    assert.strictEqual(ui.duration(), "0 sec");
    ui.clock.advance(772_000);
    ui.clock.tick();
    assert.strictEqual(ui.duration(), "12 min, 52 sec");
    ui.send({ type: "activityUpdate", activity: {
      runId: "one", id: "tool", label: "Aguardando aprovação", status: "waiting",
    } });
    ui.clock.advance(2_000);
    ui.clock.tick();
    assert.strictEqual(ui.duration(), "12 min, 54 sec");
  });

  for (const status of ["completed", "canceled", "failed"]) {
    test(`retains the final duration on ${status} without another tick`, () => {
      const ui = createWebview();
      ui.start("one");
      ui.clock.advance(772_999);
      if (status === "completed") {
        ui.send({ type: "appendMessage", message: { role: "assistant", content: "Done" } });
      }
      ui.send({ type: "activityRunFinished", runId: "one", status });
      assert.strictEqual(ui.duration(), "12 min, 52 sec");
      assert.match(ui.messages.textContent, /12 min, 52 sec/);
      assert.strictEqual(ui.clock.intervals.size, 0);
      const receiptCount = ui.messages.querySelectorAll(".chat-activity-receipt").length;
      ui.clock.advance(60_000);
      ui.clock.tick();
      ui.send({ type: "activityRunFinished", runId: "one", status });
      ui.send({ type: "activityUpdate", activity: {
        runId: "one", id: "late", label: "Late", status: "running",
      } });
      assert.strictEqual(ui.duration(), "12 min, 52 sec");
      assert.strictEqual(ui.clock.intervals.size, 0);
      assert.strictEqual(ui.messages.querySelectorAll(".chat-activity-receipt").length, receiptCount);
    });
  }

  test("does not attach a canceled task's receipt to an earlier answer", () => {
    const ui = createWebview();
    ui.send({ type: "appendMessage", message: { role: "assistant", content: "Previous answer" } });
    const previous = ui.messages.lastElementChild!;
    ui.start("new");
    ui.clock.advance(61_000);
    ui.send({ type: "activityRunFinished", runId: "new", status: "canceled" });
    assert.strictEqual(previous.querySelectorAll(".chat-activity-receipt").length, 0);
    assert.match(ui.messages.lastElementChild!.textContent, /1 min, 1 sec/);
  });

  test("cleans up timers on conversation replacement and starts the next task at zero", () => {
    const ui = createWebview();
    ui.start("old");
    ui.clock.advance(90_000);
    ui.send({ type: "replaceMessages", messages: [] });
    assert.strictEqual(ui.clock.intervals.size, 0);
    assert.strictEqual(ui.messages.children.length, 0);
    ui.start("new");
    assert.strictEqual(ui.duration(), "0 sec");
    assert.strictEqual(ui.clock.intervals.size, 1);
    ui.clock.advance(2_000);
    ui.clock.tick();
    assert.strictEqual(ui.duration(), "2 sec");
  });

  test("stops a stranded timer when the host clears busy state", () => {
    const ui = createWebview();
    ui.start("one");
    ui.clock.advance(62_000);
    ui.send({ type: "setBusy", isBusy: false });
    assert.strictEqual(ui.clock.intervals.size, 0);
    assert.match(ui.messages.textContent, /1 min, 2 sec/);
  });

  test("keeps live steps in the conversation, collapsed until requested", () => {
    const ui = createWebview();
    ui.start("inline");
    assert.strictEqual(ui.messages.children.length, 1);
    const header = ui.messages.querySelector(".chat-activity__header")!;
    const body = ui.messages.querySelector(".chat-activity__steps")!;
    ui.send({ type: "activityUpdate", activity: { runId: "inline", id: "read", label: "Lendo arquivos", status: "running" } });
    assert.match(header.textContent, /Lendo arquivos/);
    assert.strictEqual(body.hidden, true);
    ui.send({ type: "agentPlanReady", runId: "inline", plan: { summary: "Plano", steps: ["Ler", "Verificar"] } });
    ui.send({ type: "activityUpdate", activity: { runId: "inline", id: "wait", label: "Aguardando o modelo", status: "waiting" } });
    assert.strictEqual(body.hidden, true);
    header.click();
    assert.strictEqual(body.hidden, false);
    assert.strictEqual(header.getAttribute("aria-expanded"), "true");
    header.click();
    assert.strictEqual(body.hidden, true);
  });

  test("shows approval actions and preserves the decision while retiring the live activity", () => {
    const ui = createWebview();
    ui.start("approval");
    ui.send({ type: "approvalRequest", request: { id: "write", runId: "approval", title: "Editar arquivo", description: "Modificar users.py", risk: "normal" } });
    assert.strictEqual(ui.messages.querySelector(".chat-activity__steps")!.hidden, false);
    ui.messages.querySelector(".chat-approval__button--secondary")!.click();
    assert.ok(ui.posted.some((message) => message.type === "approvalDecision" && message.decision === "denied"));
    ui.send({ type: "activityRunFinished", runId: "approval", status: "canceled" });
    assert.strictEqual(ui.messages.querySelectorAll(".chat-activity").length, 0);
    assert.strictEqual(ui.messages.querySelectorAll(".chat-activity-receipt").length, 1);
    assert.match(ui.messages.textContent, /Não autorizado/);
  });

  test("keeps terminal details before their own answer without a visible metrics wall", () => {
    const ui = createWebview();
    ui.start("complete");
    ui.send({ type: "appendMessage", message: { role: "assistant", content: "Resposta" } });
    ui.clock.advance(3_000);
    ui.send({ type: "activityRunFinished", runId: "complete", status: "completed" });
    const answer = ui.messages.lastElementChild!;
    const receipt = answer.children[0];
    assert.ok(receipt.classList.contains("chat-activity-receipt"));
    assert.strictEqual(receipt.open, false);
    assert.strictEqual(receipt.children[0].tagName, "summary");
    assert.match(receipt.children[0].textContent, /3 sec/);
    assert.strictEqual(ui.messages.querySelectorAll(".chat-activity").length, 0);
  });

  test("secondary composer actions retain their routing and approval behavior", () => {
    const ui = createWebview();
    ui.node("chat-options").open = true;
    ui.node("chat-options").emit("toggle");
    ui.node("chat-runtime-toggle").click();
    assert.strictEqual(ui.node("chat-runtime-label").textContent, "Todos");
    assert.strictEqual(ui.node("chat-runtime-menu").hidden, false);
    ui.node("chat-runtime-menu").children.find((option) => option.dataset.choiceValue === "cloud")!.click();
    assert.strictEqual(ui.node("chat-runtime-label").textContent, "Nuvem");
    ui.node("chat-options").open = true;
    ui.node("chat-options").emit("toggle");
    ui.node("chat-autonomy-toggle").click();
    assert.strictEqual(ui.node("chat-options-trigger").dataset.autonomy, "ask");
    ui.node("chat-autonomy-menu").children.find((option) => option.dataset.choiceValue === "autoEdit")!.click();
    assert.strictEqual(ui.node("chat-options-trigger").dataset.autonomy, "autoEdit");
    assert.match(ui.node("chat-options-trigger").getAttribute("aria-label")!, /Editar automaticamente/);
    ui.node("chat-options").open = true;
    ui.node("navbrain-index-button").click();
    assert.strictEqual(ui.node("chat-options").open, false);
    assert.ok(ui.posted.some((message) => message.type === "settingsAction" && message.action === "navBrainIndex"));
  });

  test("opens explicit mode choices without changing the mode until one is selected", () => {
    const ui = createWebview();
    ui.node("chat-mode-toggle").click();
    assert.strictEqual(ui.node("chat-mode-label").textContent, "Auto");
    assert.strictEqual(ui.node("chat-mode-menu").hidden, false);
    assert.strictEqual(ui.node("chat-mode-toggle").getAttribute("aria-expanded"), "true");
    const choice = ui.node("chat-mode-menu").children.find((option) => option.dataset.choiceValue === "shadow")!;
    choice.click();
    assert.strictEqual(ui.node("chat-mode-label").textContent, "Shadow");
    assert.strictEqual(choice.getAttribute("aria-selected"), "true");
    assert.strictEqual(ui.node("chat-mode-menu").hidden, true);
    assert.strictEqual(ui.state().chatMode, "shadow");
    ui.node("chat-message").value = "Explain this code";
    ui.node("send-message-button").click();
    assert.ok(ui.posted.some((message) => message.type === "sendMessage" && message.mode === "shadow"));
  });

  test("keeps footer preferences synchronized with the options menu and sent request", () => {
    const ui = createWebview();
    ui.node("chat-runtime-trigger").click();
    assert.strictEqual(ui.node("chat-runtime-label").textContent, "Todos");
    const runtime = ui.node("chat-runtime-inline-menu");
    assert.strictEqual(runtime.hidden, false);
    assert.strictEqual(runtime.style.left, "40px");
    assert.strictEqual(runtime.style.top, "514px");
    runtime.children.find((option) => option.dataset.choiceValue === "local")!.click();
    assert.strictEqual(runtime.hidden, true);
    assert.strictEqual(ui.node("chat-runtime-label").textContent, "Local");
    assert.strictEqual(ui.node("chat-runtime-inline-label").textContent, "Local");
    assert.strictEqual(ui.node("chat-runtime-menu").children.find((option) => option.dataset.choiceValue === "local")!.getAttribute("aria-selected"), "true");

    ui.node("chat-autonomy-toggle").click();
    ui.node("chat-autonomy-menu").children.find((option) => option.dataset.choiceValue === "autoEdit")!.click();
    assert.strictEqual(ui.node("chat-autonomy-trigger").dataset.autonomy, "autoEdit");
    assert.strictEqual(ui.node("chat-autonomy-inline-label").textContent, "Autoeditar");
    assert.strictEqual(ui.node("chat-autonomy-inline-menu").children.find((option) => option.dataset.choiceValue === "autoEdit")!.getAttribute("aria-selected"), "true");
    ui.node("chat-autonomy-trigger").click();
    ui.node("chat-autonomy-inline-menu").children.find((option) => option.dataset.choiceValue === "planOnly")!.click();
    assert.strictEqual(ui.node("chat-autonomy-toggle").dataset.autonomy, "planOnly");
    ui.node("chat-message").value = "Plan this change";
    ui.node("send-message-button").click();
    assert.ok(ui.posted.some((message) => message.type === "sendMessage" && message.runtimePreference === "local" && message.autonomy === "planOnly"));
  });

  test("opens only one footer popup at a time without changing preferences", () => {
    const ui = createWebview();
    ui.node("chat-runtime-trigger").click();
    ui.node("chat-autonomy-trigger").click();
    assert.strictEqual(ui.node("chat-runtime-inline-menu").hidden, true);
    assert.strictEqual(ui.node("chat-runtime-trigger").getAttribute("aria-expanded"), "false");
    assert.strictEqual(ui.node("chat-autonomy-inline-menu").hidden, false);
    assert.strictEqual(ui.node("chat-autonomy-trigger").dataset.autonomy, "ask");
    ui.node("chat-model-trigger").click();
    assert.strictEqual(ui.node("chat-autonomy-inline-menu").hidden, true);
    ui.node("chat-runtime-trigger").click();
    assert.strictEqual(ui.node("chat-model-menu").hidden, true);
    ui.node("chat-runtime-trigger").click();
    assert.strictEqual(ui.node("chat-runtime-inline-menu").hidden, true);
    assert.strictEqual(ui.node("chat-runtime-trigger").dataset.runtime, "any");
    ui.node("chat-autonomy-trigger").click();
    ui.node("chat-options").open = true;
    ui.node("chat-options").emit("toggle");
    assert.strictEqual(ui.node("chat-autonomy-inline-menu").hidden, true);
  });

  test("keeps the secondary selectors inside a single options panel with a way back", () => {
    const ui = createWebview();
    ui.node("chat-options").open = true;
    ui.node("chat-options").emit("toggle");
    ui.node("chat-autonomy-toggle").click();
    assert.strictEqual(ui.node("chat-options-root").hidden, true);
    assert.strictEqual(ui.node("chat-autonomy-menu").hidden, false);
    assert.strictEqual(ui.node("chat-options-back").hidden, false);
    assert.strictEqual(ui.node("chat-autonomy-label").textContent, "Pedir aprovação");
    ui.node("chat-options-back").click();
    assert.strictEqual(ui.node("chat-options-root").hidden, false);
    assert.strictEqual(ui.node("chat-autonomy-menu").hidden, true);
    assert.strictEqual(ui.node("chat-options").open, true);
  });

  test("does not overwrite an explicit permission choice when model controls refresh", () => {
    const ui = createWebview();
    ui.node("chat-autonomy-toggle").click();
    ui.node("chat-autonomy-menu").children.find((option) => option.dataset.choiceValue === "planOnly")!.click();
    ui.send({ type: "chatControlsData", models: [], agent: { defaultAutonomy: "autoEdit" } });
    assert.strictEqual(ui.node("chat-autonomy-label").textContent, "Somente planejar");
    assert.strictEqual(ui.state().autonomyPreset, "planOnly");
  });

  test("positions both composer popovers at their own triggers on opening", () => {
    const ui = createWebview();
    ui.node("chat-model-trigger").click();
    const menu = ui.node("chat-model-menu");
    assert.strictEqual(menu.hidden, false);
    assert.strictEqual(menu.style.left, "40px");
    assert.strictEqual(menu.style.top, "514px");
    ui.node("chat-options").open = true;
    ui.node("chat-options").emit("toggle");
    assert.strictEqual(menu.hidden, true);
    assert.strictEqual(ui.node(".chat-input__options-panel").style.left, "132px");
    assert.strictEqual(ui.node(".chat-input__options-panel").style.top, "514px");
  });

  test("keeps verification and review findings visible in the collapsed outcome", () => {
    for (const history of [
      { verification: { status: "failed", summary: "Tests failed" } },
      { review: { status: "findings", summary: "Review needs attention" } },
    ]) {
      const ui = createWebview();
      ui.start("attention");
      ui.send({ type: "agentRunHistory", runId: "attention", history: { status: "completed", ...history } });
      const receipt = ui.messages.querySelector(".chat-activity-receipt")!;
      assert.match(receipt.children[0].textContent, /Concluído com pendências/);
      assert.strictEqual(receipt.open, false);
    }
  });

  test("ignores late approvals after a canceled run instead of reviving its controls", () => {
    const ui = createWebview();
    ui.start("retired");
    ui.send({ type: "activityRunFinished", runId: "retired", status: "canceled" });
    ui.send({ type: "approvalRequest", request: { id: "late", runId: "retired", title: "Late request" } });
    assert.strictEqual(ui.messages.querySelectorAll(".chat-approval").length, 0);
    assert.strictEqual(ui.messages.querySelectorAll(".chat-activity").length, 0);
  });

  test("runs the actual minified production webview helpers without name dependencies", () => {
    const built = buildSync({
      entryPoints: [path.resolve(__dirname, "../../src/ui/scripts/chatInputScript.ts")],
      bundle: true, minify: true, write: false, platform: "node", format: "cjs",
    });
    const module = { exports: {} as { renderChatInputScript(): string } };
    vm.runInNewContext(built.outputFiles[0].text, { module, exports: module.exports });
    const ui = createWebview(module.exports.renderChatInputScript());
    ui.node("chat-mode-toggle").click();
    ui.node("chat-mode-menu").children.find((option) => option.dataset.choiceValue === "shadow")!.click();
    assert.strictEqual(ui.state().chatMode, "shadow");
    ui.node("chat-model-trigger").click();
    assert.strictEqual(ui.node("chat-model-menu").style.left, "40px");
    ui.start("production");
    ui.clock.advance(772_000);
    ui.clock.tick();
    assert.strictEqual(ui.duration(), "12 min, 52 sec");
    ui.send({ type: "activityRunFinished", runId: "production", status: "completed" });
    assert.match(ui.messages.textContent, /12 min, 52 sec/);
  });
});

function fakeClock() {
  let now = 1_000;
  let nextId = 0;
  const intervals = new Map<number, () => void>();
  return {
    intervals,
    now: () => now,
    advance: (ms: number) => { now += ms; },
    tick: () => { for (const callback of intervals.values()) { callback(); } },
    setInterval: (callback: () => void, ms: number) => {
      assert.strictEqual(ms, 1_000);
      const id = ++nextId;
      intervals.set(id, callback);
      return id;
    },
    clearInterval: (id: number) => { intervals.delete(id); },
  };
}

// Minimal DOM fixture: run the complete generated script and its message handler,
// not copies of the production lifecycle functions. No browser or API required.
class TestElement {
  children: TestElement[] = [];
  className = "";
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  hidden = false;
  value = "";
  open = false;
  rect = { left: 40, right: 80, top: 700, bottom: 724, width: 40, height: 24 };
  parentElement?: TestElement;
  constructor(readonly tagName = "div") {}
  private listeners = new Map<string, Array<() => void>>();
  private text = "";
  private attributes = new Map<string, string>();
  classList = {
    contains: (name: string) => this.className.split(" ").includes(name),
    add: (name: string) => { this.classList.toggle(name, true); },
    remove: (name: string) => { this.classList.toggle(name, false); },
    toggle: (name: string, force?: boolean) => {
      const enabled = force ?? !this.classList.contains(name);
      this.className = this.className.split(" ").filter((part) => part !== name).join(" ");
      if (enabled) { this.className += " " + name; }
      return enabled;
    },
  };
  get textContent(): string { return this.text + this.children.map((child) => child.textContent).join(""); }
  set textContent(value: string) { this.text = value; this.children = []; }
  get lastElementChild() { return this.children.at(-1); }
  append(...children: TestElement[]) {
    for (const child of children) { child.remove(); child.parentElement = this; this.children.push(child); }
  }
  prepend(child: TestElement) { child.remove(); child.parentElement = this; this.children.unshift(child); }
  remove() {
    if (this.parentElement) { this.parentElement.children = this.parentElement.children.filter((child) => child !== this); }
    this.parentElement = undefined;
  }
  replaceChildren(...children: TestElement[]) {
    for (const child of this.children) { child.parentElement = undefined; }
    this.children = []; this.text = ""; this.append(...children);
  }
  setAttribute(key: string, value: string) { this.attributes.set(key, value); }
  getAttribute(key: string) { return this.attributes.get(key); }
  addEventListener(type: string, handler: () => void) {
    this.listeners.set(type, [...this.listeners.get(type) ?? [], handler]);
  }
  emit(type: string) { for (const handler of this.listeners.get(type) ?? []) { handler(); } }
  click() { this.emit("click"); }
  getBoundingClientRect() { return this.rect; }
  focus() { /* No browser focus in unit tests. */ }
  contains(child: TestElement): boolean { return this === child || this.children.some((item) => item.contains(child)); }
  querySelectorAll(selector: string): TestElement[] {
    return this.children.flatMap((child) => [
      ...(child.classList.contains(selector.slice(1)) ? [child] : []),
      ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector: string): TestElement | undefined { return this.querySelectorAll(selector)[0]; }
  cloneNode(deep: boolean): TestElement {
    const clone = new TestElement();
    clone.className = this.className;
    clone.textContent = this.text;
    if (deep) { clone.append(...this.children.map((child) => child.cloneNode(true))); }
    return clone;
  }
}

function createWebview(script = renderChatInputScript()) {
  const clock = fakeClock();
  const nodes = new Map<string, TestElement>();
  const node = (id: string) => {
    if (!nodes.has(id)) {
      const element = new TestElement();
      if (["chat-model-menu", "chat-mode-menu", "chat-runtime-menu", "chat-autonomy-menu", "chat-runtime-inline-menu", "chat-autonomy-inline-menu", ".chat-input__options-panel"].includes(id)) {
        element.rect = { left: 0, right: 260, top: 0, bottom: 180, width: 260, height: 180 };
        element.hidden = id !== ".chat-input__options-panel";
      }
      if (id === "chat-options-trigger") {
        element.rect = { left: 364, right: 392, top: 700, bottom: 728, width: 28, height: 28 };
      }
      const icon = new TestElement();
      icon.className = "codicon";
      if (["chat-mode-toggle", "chat-runtime-toggle", "chat-autonomy-toggle", "chat-runtime-trigger", "chat-autonomy-trigger"].includes(id)) {
        element.append(icon);
      }
      nodes.set(id, element);
    }
    return nodes.get(id)!;
  };
  let onMessage: (event: { data: unknown }) => void = () => assert.fail("Missing message handler");
  const posted: Array<Record<string, unknown>> = [];
  let state: Record<string, unknown> = {};
  const document = {
    getElementById: node,
    querySelector: node,
    querySelectorAll: () => [],
    createElement: (tag: string) => new TestElement(tag),
    createTextNode: (text: string) => { const element = new TestElement(); element.textContent = text; return element; },
    addEventListener: () => undefined,
  };
  vm.runInNewContext(script.replace(/^\s*<script>/, "").replace(/<\/script>\s*$/, ""), {
    document,
    performance: { now: clock.now },
    acquireVsCodeApi: () => ({ getState: () => state, setState: (value: Record<string, unknown>) => { state = value; }, postMessage: (message: Record<string, unknown>) => posted.push(message) }),
    window: {
      innerWidth: 420, innerHeight: 800,
      setInterval: clock.setInterval, clearInterval: clock.clearInterval,
      setTimeout: () => 0, clearTimeout: () => undefined,
      addEventListener: (type: string, handler: typeof onMessage) => { if (type === "message") { onMessage = handler; } },
    },
  });
  return {
    clock,
    node,
    posted,
    state: () => state,
    messages: node("chat-messages"),
    send: (message: unknown) => onMessage({ data: message }),
    start: (runId: string) => onMessage({ data: { type: "activityRunStarted", runId } }),
    duration: () => node("chat-messages").querySelector(".chat-activity__duration")?.textContent,
  };
}
