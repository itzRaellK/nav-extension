import assert from "node:assert/strict";
import { roleLabel } from "./userService.mjs";

assert.equal(roleLabel("admin"), "primary administrator");
assert.equal(roleLabel("member"), "standard user");
