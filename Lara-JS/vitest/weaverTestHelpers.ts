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
    await Weaver.runWithContext(context, async () => {
      try {
        context.runSources(Object.keys(codes), Object.values(codes));
        await runTest();
      } finally {
        context.shutdown();
      }
    });
  });
}
