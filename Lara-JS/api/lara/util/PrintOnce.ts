import { getExecutionContext } from "./ExecutionContext.ts";

export default class PrintOnce {
  private static readonly defaultMessagesSet = new Set<string>();

  static get messagesSet(): Set<string> {
    return getExecutionContext()?.messagesSet ?? PrintOnce.defaultMessagesSet;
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
