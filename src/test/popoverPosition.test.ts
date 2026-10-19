import * as assert from "assert";
import { getPopoverPosition } from "../ui/scripts/popoverPosition";

suite("Composer popover positioning", () => {
  const menu = { width: 260, height: 180 };
  const viewport = { width: 720, height: 800 };

  test("opens directly above the model trigger rather than at the composer edge", () => {
    const position = getPopoverPosition({ left: 78, right: 146, top: 700, bottom: 724 }, menu, viewport);
    assert.strictEqual(position.left, 78);
    assert.strictEqual(position.top + position.maxHeight, 694);
  });

  test("aligns the options menu to its own trigger's right edge", () => {
    const position = getPopoverPosition({ left: 620, right: 648, top: 700, bottom: 728 }, menu, viewport, "end");
    assert.strictEqual(position.left + menu.width, 648);
    assert.strictEqual(position.top + position.maxHeight, 694);
  });

  test("shifts horizontally only when the trigger alignment would clip the menu", () => {
    const position = getPopoverPosition({ left: 100, right: 130, top: 700, bottom: 724 }, menu, { width: 280, height: 800 });
    assert.strictEqual(position.left, 12);
    assert.strictEqual(position.left + menu.width, 272);
    assert.strictEqual(position.top + position.maxHeight, 694);
  });

  test("opens below a trigger near the top of the webview", () => {
    const position = getPopoverPosition({ left: 40, right: 80, top: 20, bottom: 44 }, menu, viewport);
    assert.strictEqual(position.top, 50);
    assert.strictEqual(position.maxHeight, menu.height);
  });

  test("constrains tall menus to the available side while keeping them beside the trigger", () => {
    const position = getPopoverPosition({ left: 10, right: 38, top: 90, bottom: 114 }, { width: 300, height: 400 }, { width: 280, height: 200 });
    assert.strictEqual(position.maxWidth, 264);
    assert.strictEqual(position.maxHeight, 76);
    assert.strictEqual(position.top, 8);
    assert.strictEqual(position.left, 8);
  });
});
