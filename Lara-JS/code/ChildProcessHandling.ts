import Debug from "debug";
import { ChildProcess } from "child_process";

const debug = Debug("ChildProcessHandling");

/** Every live child of this process, killed when the process is told to terminate. */
const activeChildProcesses: Record<number, ChildProcess> = {};
let terminationSignalsInstalled = false;

export function getActiveChildProcesses(): typeof activeChildProcesses {
  return activeChildProcesses;
}

export function addActiveChildProcess(child: ChildProcess) {
  if (child.pid === undefined) {
    throw new Error("Child process doesn't have a pid");
  }
  const pid = child.pid;

  activeChildProcesses[pid] = child;

  // Listen for the 'exit' event of the child process
  child.once("exit", () => {
    delete activeChildProcesses[pid];
  });
}

export async function handleExit(exitProcess = true): Promise<void> {
  const closingChildren = Object.values(activeChildProcesses).map(
    (child) =>
      new Promise<void>((resolve) => {
        child.once("exit", () => resolve());
        child.kill();
      }),
  );

  try {
    await Promise.all(closingChildren);
    debug("Closed all child processes");
    if (exitProcess) {
      process.exit();
    }
  } catch (error: unknown) {
    debug(`Error closing child processes: ${String(error)}`);
  }
}

/** Installs the handlers once per process, however many launchers exist. */
export function listenForTerminationSignals(): void {
  if (terminationSignalsInstalled) {
    return;
  }
  terminationSignalsInstalled = true;

  const exit = () => void handleExit();
  for (const signal of ["SIGINT", "SIGTERM", "SIGQUIT"] as const) {
    process.on(signal, exit);
  }

  const fail = (error: unknown) => {
    console.error(error);
    process.exitCode = 1;
    exit();
  };
  process.on("uncaughtException", fail);
  process.on("unhandledRejection", fail);
}
