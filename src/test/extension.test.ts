import * as assert from "assert";
import * as vscode from "vscode";

suite("Extension activation", () => {
  test("contributes the production Nav command surface", async () => {
    const extension = vscode.extensions.all.find(
      (candidate) => candidate.packageJSON.name === "nav",
    );

    assert.ok(extension, "Nav extension should be available in the test host");
    await extension.activate();

    const commands = await vscode.commands.getCommands(true);

    for (const command of [
      "nav.openChat",
      "nav.newChat",
      "nav.stopResponse",
      "nav.undoLastAgentRun",
      "nav.openSettings",
      "nav.addModel",
      "nav.toggleModelStatus",
      "nav.testModels",
      "nav.setProviderApiKey",
      "nav.navBrainStatus",
      "nav.navBrainClearStorage",
      "nav.projectMemoryInspect",
    ]) {
      assert.ok(commands.includes(command), `${command} should be registered`);
    }

    assert.ok(!commands.includes("nav.helloWorld"));
  });
});
