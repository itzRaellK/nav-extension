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

  test("runs the actual minified production webview helpers without name dependencies", () => {
    const built = buildSync({
      entryPoints: [path.resolve(__dirname, "../../src/ui/scripts/chatInputScript.ts")],
      bundle: true, minify: true, write: false, platform: "node", format: "cjs",
    });
    const module = { exports: {} as { renderChatInputScript(): string } };
    vm.runInNewContext(built.outputFiles[0].text, { module, exports: module.exports });
    const ui = createWebview(module.exports.renderChatInputScript());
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
  style = {};
  hidden = false;
  value = "";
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
  append(...children: TestElement[]) { this.children.push(...children); }
  replaceChildren(...children: TestElement[]) { this.children = children; this.text = ""; }
  setAttribute(key: string, value: string) { this.attributes.set(key, value); }
  getAttribute(key: string) { return this.attributes.get(key); }
  addEventListener() { /* Events unrelated to timing are not dispatched. */ }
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
      const icon = new TestElement();
      icon.className = "codicon";
      if (["chat-mode-toggle", "chat-runtime-toggle", "chat-autonomy-toggle"].includes(id)) {
        element.append(icon);
      }
      nodes.set(id, element);
    }
    return nodes.get(id)!;
  };
  let onMessage: (event: { data: unknown }) => void = () => assert.fail("Missing message handler");
  const document = {
    getElementById: node,
    querySelector: node,
    querySelectorAll: () => [],
    createElement: () => new TestElement(),
    createTextNode: (text: string) => { const element = new TestElement(); element.textContent = text; return element; },
    addEventListener: () => undefined,
  };
  vm.runInNewContext(script.replace(/^\s*<script>/, "").replace(/<\/script>\s*$/, ""), {
    document,
    performance: { now: clock.now },
    acquireVsCodeApi: () => ({ getState: () => ({}), setState: () => undefined, postMessage: () => undefined }),
    window: {
      setInterval: clock.setInterval, clearInterval: clock.clearInterval,
      setTimeout: () => 0, clearTimeout: () => undefined,
      addEventListener: (type: string, handler: typeof onMessage) => { if (type === "message") { onMessage = handler; } },
    },
  });
  return {
    clock,
    messages: node("chat-messages"),
    send: (message: unknown) => onMessage({ data: message }),
    start: (runId: string) => onMessage({ data: { type: "activityRunStarted", runId } }),
    duration: () => node("chat-activity-dock").querySelector(".chat-activity__duration")?.textContent,
  };
}
