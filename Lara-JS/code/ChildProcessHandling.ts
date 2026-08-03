import Debug from "debug";
import { ChildProcess } from "child_process";

const debug = Debug("ChildProcessHandling");

const registries = new Set<ChildProcessRegistry>();
let terminationSignalsInstalled = false;

export class ChildProcessRegistry {
  private readonly activeChildProcesses: Record<number, ChildProcess> = {};
  private readonly closingChildProcesses = new Set<number>();

  public constructor() {
    registries.add(this);
  }

  public getActiveChildProcesses(): Record<number, ChildProcess> {
    return this.activeChildProcesses;
  }

  public getActiveChildProcess(): ChildProcess | undefined {
    return Object.values(this.activeChildProcesses).find(
      (child) => child.exitCode === null,
    );
  }

  public addActiveChildProcess(child: ChildProcess): void {
    if (child.pid === undefined) {
      throw new Error("Child process doesn't have a pid");
    }

    const pid = child.pid;
    registries.add(this);
    this.activeChildProcesses[pid] = child;

    child.once("exit", () => {
      if (this.activeChildProcesses[pid] === child) {
        delete this.activeChildProcesses[pid];
        this.closingChildProcesses.delete(pid);
        if (Object.keys(this.activeChildProcesses).length === 0) {
          registries.delete(this);
        }
      }
    });
  }

  public async closeAll(): Promise<void> {
    const closingChildren = Object.entries(this.activeChildProcesses).map(
      ([pid, child]) => {
        const numericPid = Number(pid);
        if (this.closingChildProcesses.has(numericPid)) {
          return Promise.resolve();
        }

        if (child.exitCode !== null && child.exitCode !== undefined) {
          delete this.activeChildProcesses[numericPid];
          return Promise.resolve();
        }

        this.closingChildProcesses.add(numericPid);
        return new Promise<void>((resolve) => {
          child.once("exit", () => resolve());
          child.kill();
        });
      },
    );

    await Promise.all(closingChildren);

    if (Object.keys(this.activeChildProcesses).length === 0) {
      registries.delete(this);
    }
  }

  public dispose(): void {
    registries.delete(this);
  }
}

const defaultRegistry = new ChildProcessRegistry();

export function getActiveChildProcesses(): Record<number, ChildProcess> {
  return defaultRegistry.getActiveChildProcesses();
}

export function addActiveChildProcess(child: ChildProcess): void {
  defaultRegistry.addActiveChildProcess(child);
}

export async function handleExit(exitProcess = true): Promise<void> {
  try {
    await Promise.all([...registries].map((registry) => registry.closeAll()));
    debug("Closed all child processes");
    if (exitProcess) {
      process.exit();
    }
  } catch (error: unknown) {
    debug(`Error closing child processes: ${String(error)}`);
  }
}

function handleUncaughtException(): void {
  void handleExit();
}

export function listenForTerminationSignals(): void {
  if (terminationSignalsInstalled) {
    return;
  }

  terminationSignalsInstalled = true;
  process.on("SIGINT", handleExit);
  process.on("SIGTERM", handleExit);
  process.on("SIGQUIT", handleExit);
  process.on("uncaughtException", handleUncaughtException);
  process.on("unhandledRejection", handleUncaughtException);
}
