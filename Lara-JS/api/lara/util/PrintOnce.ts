import { ExecutionLocal } from "./ExecutionContext.ts";

const messagesSets = new ExecutionLocal(() => new Set<string>());

export default class PrintOnce {
  /** Messages already printed by the current execution. */
  static get messagesSet(): Set<string> {
    return messagesSets.get();
  }

  static message(message: string) {
    if (message === undefined) {
      return;
    }

    if (this.messagesSet.has(message)) {
      return;
    }

    this.messagesSet.add(message);

    console.log(message);
  }
}
