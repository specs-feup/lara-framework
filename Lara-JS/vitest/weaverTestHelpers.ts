import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import JavaTypes from "@specs-feup/lara/api/lara/util/JavaTypes.ts";
import Weaver from "@specs-feup/lara/api/weaver/Weaver.ts";
import { aroundEach } from "vitest";

/**
 * Registers the source code that will be used by the weaver for the purpose of this test suite.
 *
 * @param code - String containing the source code.
 */
export function registerSourceCode(code: string): void {
  registerSourceCodes({ "dummyFile.cpp": code });
}

/**
 *  Registers the source code that will be used by the weaver for the purpose of this test suite.
 *
 * @param codes - Record that maps file names to the corresponding source code.
 */
export function registerSourceCodes(codes: Record<string, string>): void {
  aroundEach(async (runTest) => {
    const context = await Weaver.createContext();
    const outputRoot = fs.mkdtempSync(
      path.join(os.tmpdir(), "lara-weaver-test-"),
    );
    await Weaver.runWithContext(context, async () => {
      try {
        context.datastore.set(
          JavaTypes.LaraiKeys.OUTPUT_FOLDER,
          new JavaTypes.File(outputRoot),
        );
        context.runSources(Object.keys(codes), Object.values(codes));
        await runTest();
      } finally {
        try {
          context.shutdown();
        } finally {
          fs.rmSync(outputRoot, { recursive: true, force: true });
        }
      }
    });
  });
}
