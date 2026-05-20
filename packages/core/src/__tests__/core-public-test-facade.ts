/**
 * Test-only facade for Vitest package-name aliases.
 *
 * Keep this module aligned with the public root barrel so packages that import
 * `@maicolextic/bg-subagents-core` in tests exercise the same API surface while
 * still resolving to TypeScript source instead of built `dist` artifacts.
 */

export * from "../policy/index.js";
export * from "../task/index.js";
export * from "../picker/index.js";
export * from "../invoker/index.js";
export * from "../obs/index.js";
export * from "../cli/index.js";
export * from "../delivery-format.js";
export * from "../activity-projection.js";

// Match the public barrel: file-routing logger wins over obs logger.
export { createLogger, type FileLogger } from "../logger.js";
