import Platforms from "./Platforms.ts";
import System from "./System.ts";
import {
  createExecutionContext,
  runWithExecutionContext,
} from "./util/ExecutionContext.ts";
import { IdGeneratorClass } from "./util/IdGenerator.ts";

describe("contextual Lara state", () => {
  it("keeps platform overrides isolated across interleaved executions", async () => {
    const contexts = [
      createExecutionContext(new IdGeneratorClass()),
      createExecutionContext(new IdGeneratorClass()),
    ];

    const results = await Promise.all(
      contexts.map((context, index) =>
        runWithExecutionContext(context, async () => {
          if (index === 0) {
            Platforms.setLinux();
          } else {
            Platforms.setWindows();
          }

          const beforeYield = [Platforms.isLinux(), Platforms.isWindows()];
          await new Promise<void>((resolve) => setImmediate(resolve));
          const afterYield = [Platforms.isLinux(), Platforms.isWindows()];

          return { beforeYield, afterYield };
        }),
      ),
    );

    expect(results).toEqual([
      { beforeYield: [true, false], afterYield: [true, false] },
      { beforeYield: [false, true], afterYield: [false, true] },
    ]);
  });

  it("keeps System's default output policy isolated across executions", async () => {
    const contexts = [
      createExecutionContext(new IdGeneratorClass()),
      createExecutionContext(new IdGeneratorClass()),
    ];

    const results = await Promise.all(
      contexts.map((context, index) =>
        runWithExecutionContext(context, async () => {
          System.defaultPrintToConsole = index === 0;
          await new Promise<void>((resolve) => setImmediate(resolve));
          return System.defaultPrintToConsole;
        }),
      ),
    );

    expect(results).toEqual([true, false]);
  });
});
