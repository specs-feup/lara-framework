import type { ChildProcess } from "child_process";
import { vi } from "vitest";
import {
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
  });
});
