import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { SERVER_VERSION } from "../src/server.js";

const require = createRequire(import.meta.url);
const pkg = require("../package.json") as { version: string };

describe("SERVER_VERSION", () => {
  it("matches the version in package.json", () => {
    expect(SERVER_VERSION).toBe(pkg.version);
  });
});
