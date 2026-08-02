import { getExecutionContext } from "./ExecutionContext.ts";

export class IdGeneratorClass {
  readonly idCounter = new Map<string, number>();

  next(key = ""): string {
    const nextId = this.idCounter.get(key) ?? 0;
    this.idCounter.set(key, nextId + 1);
    return `${key}${nextId}`;
  }

  reset(): void {
    this.idCounter.clear();
  }
}

const defaultIdGenerator = new IdGeneratorClass();

/**
 * Compatibility facade for the historical singleton. Weaver executions get a
 * private generator automatically; callers outside an execution keep the old
 * process-wide behavior.
 */
class ContextualIdGenerator {
  private get current(): IdGeneratorClass {
    return getExecutionContext()?.idGenerator ?? defaultIdGenerator;
  }

  get idCounter(): Map<string, number> {
    return this.current.idCounter;
  }

  next(key = "") {
    return this.current.next(key);
  }

  reset(): void {
    this.current.reset();
  }
}

const IdGenerator = new ContextualIdGenerator();

export default IdGenerator;
