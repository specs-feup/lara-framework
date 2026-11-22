import { AsyncLocalStorage } from "node:async_hooks";
import type { IdGeneratorClass } from "./IdGenerator.ts";
import type JoinPoints from "../../weaver/JoinPoints.ts";
import type { JoinpointMapper } from "../../LaraJoinPoint.ts";

/**
 * State that belongs to one logical weaver execution.
 *
 * The public Lara API is intentionally static for compatibility. The runtime
 * uses this context to give those static helpers per-execution state when
 * several tests are active in the same Node process.
 */
export interface LaraExecutionContext {
  readonly idGenerator: IdGeneratorClass;
  readonly messagesSet: Set<string>;
  joinpointMappers?: JoinpointMapper[];
  selectorJoinPointsClass?: typeof JoinPoints;
  usingLaraCommonLanguage: boolean;
  customPlatform?: string;
  defaultPrintToConsole?: boolean;
  // oxlint-disable-next-line typescript/no-explicit-any
  scriptOutput: Record<string, any>;
  output?: string[];
}

const executionContext = new AsyncLocalStorage<LaraExecutionContext>();
let defaultExecutionContext: LaraExecutionContext | undefined;

export function getExecutionContext(): LaraExecutionContext | undefined {
  return executionContext.getStore() ?? defaultExecutionContext;
}

/**
 * Sets the context used by the compatibility APIs when no async context has
 * been entered. The normal Weaver launcher uses this for its default session.
 */
export function setDefaultExecutionContext(
  context: LaraExecutionContext | undefined,
): void {
  defaultExecutionContext = context;
}

export function createExecutionContext(
  idGenerator: IdGeneratorClass,
): LaraExecutionContext {
  return {
    idGenerator,
    messagesSet: new Set<string>(),
    usingLaraCommonLanguage: false,
    scriptOutput: {},
  };
}

export function runWithExecutionContext<T>(
  context: LaraExecutionContext,
  callback: () => T,
): T {
  return executionContext.run(context, callback);
}

/**
 * Enters a context for the current async execution chain. This is useful from
 * a test hook, where the callback that establishes the context is separate
 * from the test callback that consumes it.
 */
export function enterExecutionContext(context: LaraExecutionContext): void {
  executionContext.enterWith(context);
}
