import Weaver from "./Weaver.ts";
import { ExecutionLocal } from "../lara/util/ExecutionContext.ts";

const scriptOutput = new ExecutionLocal<Record<string, unknown>>(() => ({}));

/**
 * Utility methods related to execution of scripts in a LARA environment.
 *
 * @deprecated Nothing uses this
 */
export default class Script {
  /**
   * Sets the output of the script, which will be written to disk when using the flag -r
   *
   * @param value - the output of this script
   */
  static setOutput(value: Record<string, unknown>) {
    scriptOutput.set(value);
  }

  /**
   * Reads the value set by Script.setOutput()
   *
   * @returns The value set by Script.setOutput()
   */
  static getOutput(): Record<string, unknown> {
    return scriptOutput.get();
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
