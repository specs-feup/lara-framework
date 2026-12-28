import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import JavaTypes from "../api/lara/util/JavaTypes.ts";
import java from "java";
import type { Environment } from "vitest/runtime";
import { Weaver } from "../code/Weaver.ts";
import type WeaverConfiguration from "../code/WeaverConfiguration.ts";

export interface WeaverEnvironmentOptions extends Record<string, unknown> {
  weaver: WeaverConfiguration;
}

const exitProcess = process.exit.bind(process);

const environment: Environment = {
  name: "weaver",
  viteEnvironment: "ssr",

  async setup(global, rawOptions) {
    const options = rawOptions as unknown as WeaverEnvironmentOptions;
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lara-weaver-worker-"));

    // Vitest sends all results (including worker coverage) before it terminates
    // the fork. Stopping node-java any earlier also closes Vitest's IPC handle.
    const stop = async () => {
      let exitCode = 0;

      try {
        await Weaver.shutdown();
        java.stop();
      } catch (error) {
        console.error("Failed to stop the Weaver Java runtime cleanly.", error);
        exitCode = 1;
      } finally {
        try {
          fs.rmSync(outputRoot, { recursive: true, force: true });
        } finally {
          exitProcess(exitCode);
        }
      }
    };

    const message = {
      args: { _: [], $0: "" },
      config: options.weaver,
    };

    try {
      await Weaver.setupWeaver(message.args, message.config);
      Weaver.getDatastore().set(JavaTypes.LaraiKeys.OUTPUT_FOLDER, new JavaTypes.File(outputRoot));
      await Weaver.start();
    } catch (error) {
      fs.rmSync(outputRoot, { recursive: true, force: true });
      throw error;
    }
    process.once("SIGTERM", () => void stop());

    return {
      teardown() {},
    };
  },
};

export default environment;
