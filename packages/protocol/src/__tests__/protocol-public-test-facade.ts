/**
 * Test-only facade for Vitest package-name aliases.
 *
 * Keep aligned with the public root barrel so workspace tests resolve the
 * TypeScript source API instead of requiring prebuilt `dist` artifacts.
 */

export {
  PROTOCOL_VERSION,
  isCompatibleProtocol,
  type ProtocolVersion,
  type ProtocolCompatibilityResult,
} from "../version.js";

export {
  CompletionEventSchema,
  HistoryConfigSchema,
  ModeSchema,
  PickerEventSchema,
  PolicySchema,
  SecurityLimitsSchema,
  TaskEnvelopeSchema,
  TaskErrorSchema,
  TaskIdSchema,
  TaskStatusSchema,
  TelemetryConfigSchema,
} from "../schemas.js";

export {
  unsafeTaskId,
  type CompletionEvent,
  type HistoryConfig,
  type Mode,
  type PickerEvent,
  type PickerOpts,
  type PickerResult,
  type Policy,
  type SecurityLimits,
  type TaskEnvelope,
  type TaskId,
  type TaskStatus,
  type TelemetryConfig,
  type TerminalTaskStatus,
} from "../types.js";

export {
  BgLimitError,
  IncompatibleProtocolError,
  PolicyValidationError,
  type BgLimitContext,
  type IncompatibleProtocolCode,
  type IncompatibleProtocolContext,
  type PolicyValidationContext,
} from "../errors.js";
