import Platforms from "./Platforms.ts";
import System from "./System.ts";
import {
  LaraJoinPoint,
  registerGlobalJoinpointMapper,
  registerJoinpointMapper,
} from "../LaraJoinPoint.ts";
import JoinPoints from "../weaver/JoinPoints.ts";
import Selector, { setSelectorJoinPointsClass } from "../weaver/Selector.ts";
import Weaver, {
  isUsingLaraCommonLanguage,
  setUsingLaraCommonLanguage,
} from "../weaver/Weaver.ts";
import { LaraExecution } from "./util/ExecutionContext.ts";

describe("contextual Lara state", () => {
  it("keeps platform overrides isolated across interleaved executions", async () => {
    const contexts = [new LaraExecution(), new LaraExecution()];

    const results = await Promise.all(
      contexts.map((context, index) =>
        context.run(async () => {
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
    const contexts = [new LaraExecution(), new LaraExecution()];

    const results = await Promise.all(
      contexts.map((context, index) =>
        context.run(async () => {
          System.defaultPrintToConsole = index === 0;
          await new Promise<void>((resolve) => setImmediate(resolve));
          return System.defaultPrintToConsole;
        }),
      ),
    );

    expect(results).toEqual([true, false]);
  });

  it("keeps joinpoint mappers isolated across executions", async () => {
    const contexts = [new LaraExecution(), new LaraExecution()];
    const names = ["ContextualFirst", "ContextualSecond"];

    const results = await Promise.all(
      contexts.map((context, index) =>
        context.run(async () => {
          registerJoinpointMapper({ [names[index]]: LaraJoinPoint });
          await new Promise<void>((resolve) => setImmediate(resolve));
          return {
            own: Weaver.findJoinpointType(names[index]) === LaraJoinPoint,
            other: Weaver.findJoinpointType(names[1 - index]) === undefined,
          };
        }),
      ),
    );

    expect(results).toEqual([
      { own: true, other: true },
      { own: true, other: true },
    ]);
  });

  it("layers global mappers, including late ones, under each execution's own", async () => {
    class Own extends LaraJoinPoint {}
    await new LaraExecution().run(async () => {
      registerJoinpointMapper({ ContextualOwn: Own });
      expect(Weaver.findJoinpointType("ContextualLateGlobal")).toBeUndefined();

      // Generated weaver modules can load after an execution has resolved its mappers
      registerGlobalJoinpointMapper({ ContextualLateGlobal: LaraJoinPoint });

      expect(Weaver.findJoinpointType("ContextualLateGlobal")).toBe(LaraJoinPoint);
      expect(Weaver.findJoinpointType("ContextualOwn")).toBe(Own);
    });
  });

  it("keeps selector traversal overrides isolated across executions", async () => {
    const visits: string[] = [];

    await Promise.all(["first", "second"].map((name) => {
      class SessionJoinPoints extends JoinPoints {
        static override root() {
          visits.push(name);
          return new LaraJoinPoint({});
        }
      }

      const context = new LaraExecution();
      return context.run(async () => {
        setSelectorJoinPointsClass(SessionJoinPoints);
        await new Promise<void>((resolve) => setImmediate(resolve));
        new Selector();
      });
    }));

    expect(visits).toEqual(["first", "second"]);
  });

  it("keeps Lara Common Language mode isolated across executions", async () => {
    const contexts = [new LaraExecution(), new LaraExecution()];

    const results = await Promise.all(
      contexts.map((context, index) =>
        context.run(async () => {
          setUsingLaraCommonLanguage(index === 0);
          await new Promise<void>((resolve) => setImmediate(resolve));
          return isUsingLaraCommonLanguage();
        }),
      ),
    );

    expect(results).toEqual([true, false]);
  });
});
