import { getExecutionContext } from "./ExecutionContext.ts";

export class IdGeneratorClass {
  idCounter = new Map<string, number>();

  next(key = "") {
    const currentId = this.idCounter.get(key);

    if (currentId !== undefined) {
      this.idCounter.set(key, currentId + 1);
    } else {
      this.idCounter.set(key, 0);
    }

    return `${key}${this.idCounter.get(key) ?? ""}`;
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
}

const IdGenerator = new ContextualIdGenerator();

export default IdGenerator;
