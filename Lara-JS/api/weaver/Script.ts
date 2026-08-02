import Weaver from "./Weaver.ts";
import { getExecutionContext } from "../lara/util/ExecutionContext.ts";

/**
 * Utility methods related to execution of scripts in a LARA environment.
 *
 * @deprecated Nothing uses this
 */
export default class Script {
  // oxlint-disable-next-line typescript/no-explicit-any
  private static defaultScriptOutput: Record<string, any> = {};

  /**
   * Sets the output of the script, which will be written to disk when using the flag -r
   *
   * @param value - the output of this script
   */
  // oxlint-disable-next-line typescript/no-explicit-any
  static setOutput(value: Record<string, any>) {
    const context = getExecutionContext();
    if (context === undefined) {
      Script.defaultScriptOutput = value;
    } else {
      context.scriptOutput = value;
    }
  }

  /**
   * Reads the value set by Script.setOutput()
   *
   * @returns The value set by Script.setOutput()
   */
  // oxlint-disable-next-line typescript/no-explicit-any
  static getOutput(): Record<string, any> {
    return getExecutionContext()?.scriptOutput ?? Script.defaultScriptOutput;
  }

  /**
   * Returns the input values passed using the flag -av
   *
   * @returns An object with the input arguments passed by command line
   */
  // oxlint-disable-next-line typescript/no-explicit-any
  static getInput(): any {
    return Weaver.laraArgs;
  }
}
