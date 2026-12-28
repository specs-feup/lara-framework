import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import JavaTypes from "@specs-feup/lara/api/lara/util/JavaTypes.ts";
import Weaver from "@specs-feup/lara/api/weaver/Weaver.ts";
import type { WeaverContext } from "@specs-feup/lara/code/WeaverContext.ts";
import { aroundEach } from "vitest";

/**
 * Runs `callback` inside a new weaver session whose output folder is a private temporary
 * directory. The session is shut down and the directory deleted afterwards, whatever the outcome.
 *
 * The callback, and everything it awaits, sees the session through the static Lara API, so
 * concurrent tests in one worker do not observe each other.
 */
export async function withWeaverSession<T>(
  callback: (context: WeaverContext, outputRoot: string) => Promise<T> | T,
): Promise<T> {
  const context = await Weaver.createContext();
  const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lara-weaver-test-"));

  try {
    context.datastore.set(JavaTypes.LaraiKeys.OUTPUT_FOLDER, new JavaTypes.File(outputRoot));
    return await context.run(() => callback(context, outputRoot));
  } finally {
    try {
      await context.shutdown();
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  }
}

/**
 * Registers the source code that will be used by the weaver for the purpose of this test suite.
 *
 * @param code - Source code to be used by the weaver.
 */
export function registerSourceCode(code: string): void {
  registerSourceCodes({ "dummyFile.cpp": code });
}

/**
 * Registers the source codes that will be used by the weaver for the purpose of this test suite.
 * Every test gets its own session, parsed from these sources.
 *
 * @param codes - Record that maps file names to the corresponding source code.
 */
export function registerSourceCodes(codes: Record<string, string>): void {
  aroundEach(async (runTest) => {
    await withWeaverSession(async (context) => {
      await context.runSources(Object.keys(codes), Object.values(codes));
      await runTest();
    });
  });
}
