import { ExecutionLocal } from "./ExecutionContext.ts";

export class IdGeneratorClass {
  readonly idCounter = new Map<string, number>();

  next(key = ""): string {
    const nextId = this.idCounter.get(key) ?? 0;
    this.idCounter.set(key, nextId + 1);
    return `${key}${nextId}`;
  }
}

const generators = new ExecutionLocal(() => new IdGeneratorClass());

/**
 * Generator of the current execution, so concurrent executions number their ids independently.
 */
class CurrentIdGenerator {
  get idCounter(): Map<string, number> {
    return generators.get().idCounter;
  }

  next(key = ""): string {
    return generators.get().next(key);
  }
}

const IdGenerator = new CurrentIdGenerator();

export default IdGenerator;
