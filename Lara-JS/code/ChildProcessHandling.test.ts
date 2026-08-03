import type { ChildProcess } from "child_process";
import { vi } from "vitest";
import {
  ChildProcessRegistry,
  addActiveChildProcess,
  handleExit,
  getActiveChildProcesses,
} from "./ChildProcessHandling.ts";

describe("ChildProcessHandling", () => {
  describe("addActiveChildProcess", () => {
    it("should add the child process to the activeChildProcesses object", () => {
      const childProcess = {
        pid: 123,
        once: (_event: string, _callback: () => void): void => {},
      } as unknown as ChildProcess;
      addActiveChildProcess(childProcess);
      expect(getActiveChildProcesses()[123]).toBe(childProcess);
    });
  });

  describe("handleExit", () => {
    it("should close all child processes", async () => {
      const childProcess1 = {
        pid: 123,
        kill: () => {},
        once: (_event: string, callback: () => void): void => {
          callback();
        },
      } as unknown as ChildProcess;
      const childProcess2 = {
        pid: 456,
        kill: () => {},
        once: (_event: string, callback: () => void): void => {
          callback();
        },
      } as unknown as ChildProcess;
      getActiveChildProcesses()[123] = childProcess1;
      getActiveChildProcesses()[456] = childProcess2;

      const childProcessKillSpy1 = vi
        .spyOn(childProcess1, "kill")
        .mockClear();
      const childProcessOnceSpy1 = vi
        .spyOn(childProcess1, "once")
        .mockClear();
      const childProcessKillSpy2 = vi
        .spyOn(childProcess2, "kill")
        .mockClear();
      const childProcessOnceSpy2 = vi
        .spyOn(childProcess2, "once")
        .mockClear();

      await handleExit(false);

      expect(childProcessKillSpy1).toHaveBeenCalledTimes(1);
      expect(childProcessOnceSpy1).toHaveBeenCalledTimes(1);
      expect(childProcessKillSpy2).toHaveBeenCalledTimes(1);
      expect(childProcessOnceSpy2).toHaveBeenCalledTimes(1);

      vi.restoreAllMocks();
    });

    it("should close children from every registered launcher", async () => {
      const firstRegistry = new ChildProcessRegistry();
      const secondRegistry = new ChildProcessRegistry();
      let firstOnceCount = 0;
      let secondOnceCount = 0;
      const firstChild = {
        pid: 801,
        exitCode: null,
        kill: vi.fn(),
        once: vi.fn((_event: string, callback: () => void) => {
          firstOnceCount++;
          if (firstOnceCount === 2) {
            callback();
          }
        }),
      } as unknown as ChildProcess;
      const secondChild = {
        pid: 802,
        exitCode: null,
        kill: vi.fn(),
        once: vi.fn((_event: string, callback: () => void) => {
          secondOnceCount++;
          if (secondOnceCount === 2) {
            callback();
          }
        }),
      } as unknown as ChildProcess;

      firstRegistry.addActiveChildProcess(firstChild);
      secondRegistry.addActiveChildProcess(secondChild);
      await handleExit(false);

      expect(firstChild.kill).toHaveBeenCalledTimes(1);
      expect(secondChild.kill).toHaveBeenCalledTimes(1);

      firstRegistry.dispose();
      secondRegistry.dispose();
    });

    it("should close only the children owned by a registry when a launcher replaces work", async () => {
      const firstRegistry = new ChildProcessRegistry();
      const secondRegistry = new ChildProcessRegistry();
      let firstExitListenerCount = 0;
      const firstChild = {
        pid: 789,
        exitCode: null,
        kill: vi.fn(),
        once: vi.fn((event: string, callback: () => void) => {
          firstExitListenerCount++;
          if (event === "exit" && firstExitListenerCount === 2) {
            callback();
          }
        }),
      } as unknown as ChildProcess;
      const secondChild = {
        pid: 790,
        exitCode: null,
        kill: vi.fn(),
        once: vi.fn(),
      } as unknown as ChildProcess;

      firstRegistry.addActiveChildProcess(firstChild);
      secondRegistry.addActiveChildProcess(secondChild);
      await firstRegistry.closeAll();

      expect(firstChild.kill).toHaveBeenCalledTimes(1);
      expect(secondChild.kill).not.toHaveBeenCalled();

      firstRegistry.dispose();
      secondRegistry.dispose();
    });
  });
});
