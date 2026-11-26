import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Identity of one logical Lara execution.
 *
 * The public Lara API is static. Modules that keep mutable state declare it as an
 * {@link ExecutionLocal}, so every execution sees its own copy, including concurrent
 * executions that interleave across `await`s in one process. A `WeaverContext` is an
 * execution; plain executions are useful for code that needs isolated state without a weaver.
 */
export class LaraExecution {
  /** Runs `callback`, and everything it awaits, inside this execution. */
  run<T>(callback: () => T): T {
    return activeExecution.run(this, callback);
  }
}

const activeExecution = new AsyncLocalStorage<LaraExecution>();

/** Used by code that runs outside any execution, e.g. plain unit tests of Lara utilities. */
const rootExecution = new LaraExecution();

let defaultExecution: LaraExecution | undefined;

/** The execution of the caller: the innermost `run()`, else the default, else the root. */
export function currentExecution(): LaraExecution {
  return activeExecution.getStore() ?? defaultExecution ?? rootExecution;
}

/**
 * Sets the execution seen by code outside any `run()`. The launcher uses it for its single
 * session, so scripts that never call `run()` keep working.
 */
export function setDefaultExecution(execution: LaraExecution | undefined): void {
  defaultExecution = execution;
}

/** A value per execution, created on first access in each execution. */
export class ExecutionLocal<T> {
  readonly #values = new WeakMap<LaraExecution, T>();
  readonly #initial: () => T;

  constructor(initial: () => T) {
    this.#initial = initial;
  }

  get(): T {
    const execution = currentExecution();
    if (this.#values.has(execution)) {
      return this.#values.get(execution) as T;
    }

    const value = this.#initial();
    this.#values.set(execution, value);
    return value;
  }

  set(value: T): void {
    this.#values.set(currentExecution(), value);
  }
}
