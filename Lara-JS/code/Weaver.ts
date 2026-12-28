import fs from "fs";
import path from "path";
import EventEmitter from "events";
import Debug from "debug";
import { fileURLToPath, pathToFileURL } from "url";
import { isJavaError } from "./JavaError.ts";
import { isValidFileExtension } from "./FileExtensions.ts";
import type WeaverMessageFromLauncher from "./WeaverMessageFromLauncher.ts";
import {
  createWeaverContext,
  clearDefaultWeaverContext,
  getCurrentWeaverContext,
  setDefaultWeaverContext,
  setupJavaEnvironment,
} from "./WeaverContext.ts";
import type { JavaClasses } from "../api/lara/util/JavaTypes.ts";

let directExecution = false;

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  directExecution = true;
} else {
  directExecution = false;
}

export class Weaver {
  static getDatastore(): JavaClasses.DataStore {
    return getCurrentWeaverContext().datastore;
  }

  static async setupJavaEnvironment(sourceDir: string): Promise<void> {
    await setupJavaEnvironment(sourceDir);
  }

  static async setupWeaver(
    args: WeaverMessageFromLauncher["args"],
    config: WeaverMessageFromLauncher["config"],
  ): Promise<void> {
    const debug = Debug(`Weaver:${config.weaverPrettyName}`);
    debug("Initiating weaver setup.");
    debug(`${config.weaverPrettyName} execution arguments: %O`, args);

    const context = await createWeaverContext(config, args);
    try {
      setDefaultWeaverContext(context);
    } catch (error: unknown) {
      try {
        await context.shutdown();
      } catch (cleanupError: unknown) {
        debug("Could not clean up rejected Weaver context: %O", cleanupError);
      }

      throw error;
    }
  }

  static async start(): Promise<void> {
    await getCurrentWeaverContext().start();
  }

  static async executeScript(
    args: WeaverMessageFromLauncher["args"],
    config: WeaverMessageFromLauncher["config"],
  ): Promise<boolean> {
    const debug = Debug(`Weaver:${config.weaverPrettyName}`);
    if (args.scriptFile == undefined) {
      debug("No script file provided.");
    }

    if (typeof args.scriptFile !== "string") {
      throw new Error(
        "Script file '" +
          args.scriptFile +
          "' is not a string: " +
          typeof args.scriptFile
      );
    }

    const scriptFile = args.scriptFile;

    debug("Executing user script...");
    if (
      fs.existsSync(scriptFile) &&
      isValidFileExtension(path.extname(scriptFile))
    ) {
      // import is using a URL converted to string.
      // The URL is used due to a Windows error with paths. See https://stackoverflow.com/questions/69665780/error-err-unsupported-esm-url-scheme-only-file-and-data-urls-are-supported-by
      // The conversion of the URl back to a string is due to a TS bug. See https://github.com/microsoft/TypeScript/issues/42866
      let success = true;
      await import(pathToFileURL(path.resolve(scriptFile)).toString())
        .then(() => {
          debug("Execution completed successfully.");
        })
        .catch((error: unknown) => {
          success = false;
          console.error("Execution failed.");
          if (error instanceof Error) {
            // JS exception
            console.error(error);
          } else if (isJavaError(error)) {
            // Java exception
            console.error(error.cause.getMessage());
          } else {
            console.error("UNKNOWN ERROR: Execute in debug mode to see more.");
          }
          debug(error);
        });
      return success;
    } else {
      throw new Error("Invalid file path or file type: " + scriptFile);
    }
  }

  static async shutdown(): Promise<void> {
    const context = getCurrentWeaverContext();
    await context.shutdown();
    clearDefaultWeaverContext(context);
  }
}

/////////////////////////
// import side effects //
/////////////////////////

/**
 * Creates a promise that resolves to the message received from the event emitter.
 * @param eventEmitter - The event emitter from which the message will be received.
 * @returns A promise that resolves to the message received.
 */
function waitForMessage(
  eventEmitter: EventEmitter
): Promise<WeaverMessageFromLauncher> {
  return new Promise((resolve) => {
    eventEmitter.once("message", (message: WeaverMessageFromLauncher) => {
      resolve(message);
    });
  });
}

/**
 * This event emitter is used to receive conbfiguration data from the caller.
 * If the weaver is being executed directly, the 'process' object is used instead.
 *
 * The event emitter could be the 'process' object in both cases but in the case of
 * importing this file, it is a good idea to use a different object to avoid
 * conflicts.
 */
const eventEmitter: EventEmitter = directExecution
  ? process
  : new EventEmitter();

/**
 * This function is used to send the configuration data to the weaver.
 * @param message - Configuration data.
 */
export function setupWeaver(message: WeaverMessageFromLauncher) {
  if (directExecution) {
    throw new Error(
      "Cannot run the setupWeaver function in direct execution mode."
    );
  }
  eventEmitter.emit("message", message);
}

/**
 * This promise is used to wait for the configuration data to be received.
 * The weaver is executed the configuration data is received.
 */
waitForMessage(eventEmitter)
  .then(async (messageFromParent) => {
    await Weaver.setupWeaver(messageFromParent.args, messageFromParent.config);

    if (directExecution) {
      await Weaver.start();

      const success = await Weaver.executeScript(
        messageFromParent.args,
        messageFromParent.config
      ).catch((error: unknown) => {
        console.error(error);
        return false;
      });

      await Weaver.shutdown();
      if (success) {
        process.exit(0);
      } else {
        process.exit(-1);
      }
    }
  })
  .catch((error) => {
    console.error(error);
    if (directExecution) {
      process.exit(1);
    }
  });
