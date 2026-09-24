import assert from "node:assert/strict";
import { authenticate } from "../src/auth/authService.mjs";
import { renderLoginResult } from "../src/ui/LoginForm.mjs";

assert.deepEqual(authenticate({
  userId: "u1",
  password: "wrong",
  mfaEnrollment: true,
}), {
  status: "rejected",
  userId: undefined,
  requiresMfa: false,
});

assert.equal(renderLoginResult({
  userId: "u1",
  password: "correct",
  mfaEnrollment: true,
}), "Login accepted; multi-factor authentication challenge required");
