import Debug from "debug";
import yargs, { type Arguments } from "yargs";
import * as path from "path";
import * as chokidar from "chokidar";
import { hideBin } from "yargs/helpers";
import { fork, type ChildProcess } from "child_process";
import type { Writable } from "node:stream";
import { fileURLToPath } from "url";
import { dirname } from "path";
import {
  addActiveChildProcess,
  listenForTerminationSignals,
} from "./ChildProcessHandling.ts";
import type WeaverConfiguration from "./WeaverConfiguration.ts";
import type WeaverMessageFromLauncher from "./WeaverMessageFromLauncher.ts";

import { Weaver } from "./Weaver.ts";

listenForTerminationSignals();

export interface WeaverProcessOutput {
  stdout: Writable;
  stderr: Writable;
}

export default class WeaverLauncher {
  debug!: Debug.Debugger;

  private config!: WeaverConfiguration;

  private midExecution = false;

  /** The weaver this launcher forked last. Replacing work only stops this launcher's child. */
  private child?: ChildProcess;

  private readonly output?: WeaverProcessOutput;

  /** Pass separate streams for each launcher to capture Java and native process output. */
  constructor(
    config: WeaverConfiguration,
    output?: WeaverProcessOutput,
  ) {
    this.config = config;
    this.output = output;
    this.debug = Debug(`WeaverLauncher:${this.config.weaverPrettyName}:main`);
  }

  async execute(customArgs: string[] | undefined = undefined): Promise<void> {
    const cliArgs = customArgs ?? hideBin(process.argv);

    if (cliArgs.length > 0 && cliArgs[0] === "classic") {
      if (this.output !== undefined) {
        throw new Error("Process output capture requires the forked weaver launcher");
      }
      const weaverArgs = cliArgs.slice(1);

      return new Promise<void>((_resolve, _reject) => {
        try {
          console.log(
            `Executing ${this.config.weaverPrettyName} script in classic CLI mode...`
          );
          // TODO: Avoid using a third-party data object (i.e., Arguments) in our main interface
          // TODO: Use instead the argument-handling launcher Java code instead of reimplementing it
          void this.main({
            $0: weaverArgs[0],
            _: [],
            scriptFile: weaverArgs[0],
            configClassic: weaverArgs,
          } as Arguments);
        } catch (error) {
          console.error(error);
        }
      });
    }

    await this.generateConfig(customArgs).parse();
  }

  static capitalizeFirstLetter(string: string) {
    return string.charAt(0).toUpperCase() + string.slice(1);
  }

  protected main(args: Arguments): void {
    this.debug(`${this.config.weaverPrettyName} execution arguments: %O`, args);

    if (args.watch && (args.watch as string[]).length > 0) {
      for (const directory of args.watch as string[]) {
        this.debug(`Watching directory: ${directory}`);
      }

      chokidar
        .watch(args.watch as string[], { ignoreInitial: true })
        .on("all", (event: string, filepath: string) => {
          try {
            this.debug(
              `Source file event: ${WeaverLauncher.capitalizeFirstLetter(
                event
              )} '${filepath}'`
            );
            void this.executeWeaver(args);
          } catch (error) {
            console.error(error);
          }
        });
    } else {
      void this.executeWeaver(args);
    }
  }

  protected async executeWeaver(args: Arguments) {
    // Check if Classic CLI
    const isClassicCli =
      args.configClassic !== undefined && args.configClassic !== null;

    // If classic CLI, do not spawn processes, execute directly
    if (isClassicCli) {
      try {

        await Weaver.setupWeaver(args, this.config);

        // After setup, DataStore should be initialized
        //const datastore = Weaver.getDatastore();
        //console.log("DataStore: " + datastore);

        await Weaver.start();

        const success = await Weaver.executeScript(args, this.config).catch(
          (reason) => {
            console.log(reason);
            return false;
          }
        );

        await Weaver.shutdown();

        if (success) {
          process.exit(0);
        } else {
          process.exit(-1);
        }
      } catch (error) {
        console.log(error);
        process.exit(-1);
      }
    }

    if (this.midExecution) return;
    this.midExecution = true;
    const activeProcess = this.child;

    if (activeProcess?.exitCode === null) {
      const promise = new Promise((resolve) => {
        activeProcess.once("exit", (code) => {
          resolve(code);
        });
      });
      if (activeProcess.kill()) {
        await promise;
        this.debug("Killed active process");
      } else {
        throw new Error("Could not kill active process");
      }
    }

    const weaverScript = this.config.weaverFileName
      ? fileURLToPath(import.meta.resolve(this.config.weaverFileName))
      : path.join(dirname(fileURLToPath(import.meta.url)), "Weaver.ts");

    this.debug("Launcher weaver using the script '" + weaverScript + "'");

    const child = fork(weaverScript, { silent: this.output !== undefined });
    if (this.output !== undefined) {
      child.stdout!.pipe(this.output.stdout, { end: false });
      child.stderr!.pipe(this.output.stderr, { end: false });
    }
    child.send({
      config: this.config,
      args,
    } as WeaverMessageFromLauncher);

    this.child = child;
    addActiveChildProcess(child);

    // A one-shot CLI run reports its script's result to the shell. Watch mode outlives its
    // children, and callers that capture output own their process's exit code.
    const isWatching = args.watch !== undefined && (args.watch as string[]).length > 0;
    if (!isWatching && this.output === undefined) {
      child.once("exit", (code) => {
        // The code is null when a signal ended the child
        process.exitCode = code ?? 1;
      });
    }
    this.midExecution = false;
  }

  protected generateConfig(args: string[] | undefined = undefined) {
    return yargs(args ?? hideBin(process.argv))
      .scriptName(this.config.weaverName)
      .command({
        command: "$0 [script-file]",
        describe: `Execute a ${this.config.weaverPrettyName} script`,
        builder: (yargs) => {
          return yargs
            .positional("script-file", {
              describe: `Path to ${this.config.weaverPrettyName} script file`,
              type: "string",
            })
            .option("c", {
              alias: "config",
              describe: "Path to JSON config file",
              type: "string",
              config: true,
            })
            .option("w", {
              alias: "watch",
              describe: "Watch the following directory for changes",
              type: "array",
              default: [],
              defaultDescription: "none",
            });
        },
        handler: (argv) => {
          try {
            console.log(`Executing ${this.config.weaverPrettyName} script...`);
            void this.main(argv);
          } catch (error) {
            console.error(error);
          }
        },
      })
      .command({
        command: "init",
        describe: `Initialize a new ${this.config.weaverPrettyName} project`,
        handler: () => {
          // TODO: Implement
          console.log(
            `Initializing new ${this.config.weaverPrettyName} project...`
          );
          console.log("Did nothing. Not implemented yet.");
        },
      })
      .command(
        "classic",
        `Execute ${this.config.weaverPrettyName} using the 'Classic' CLI`,
        (yargs) => {
          return yargs
            .strict(false)
            .parserConfiguration({ "unknown-options-as-args": true });
        },
        (argv) => {
          try {
            console.log(
              `Executing ${this.config.weaverPrettyName} with 'Classic' CLI...`
            );
            void this.main(argv);
          } catch (error) {
            console.error(error);
          }
        }
      )
      .help()
      .showHelpOnFail(true)
      .strict(true)
      .pkgConf(this.config.weaverName);
  }
}
