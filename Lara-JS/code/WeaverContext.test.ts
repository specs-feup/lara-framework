import type WeaverConfiguration from "./WeaverConfiguration.ts";
import {
  getCurrentWeaverContext,
  setDefaultWeaverContext,
  WeaverContext,
} from "./WeaverContext.ts";
import type { JavaClasses } from "../api/lara/util/JavaTypes.ts";

const config: WeaverConfiguration = {
  weaverName: "test",
  weaverPrettyName: "Test",
  jarPath: "",
  javaWeaverQualifiedName: "test.Weaver",
};

/** A session over an engine whose run ends when the test settles `run`, recording the calls made. */
function createFakeSession() {
  const calls: string[] = [];
  const run = Promise.withResolvers<boolean>();
  const engine = {
    runP: () => {
      calls.push("run");
      return run.promise;
    },
    endP: async () => {
      calls.push("end");
      return true;
    },
  } as unknown as JavaClasses.WeaverEngine;
  const context = new WeaverContext(
    engine,
    undefined as unknown as JavaClasses.DataStore,
    config,
  );

  return { calls, context, engine, run };
}

describe("WeaverContext lifecycle", () => {
  it("keeps the engine out of reach until the run has started", async () => {
    const { calls, context, engine, run } = createFakeSession();

    const started = context.start();
    expect(() => context.javaWeaver).toThrow("still starting");
    await expect(context.start()).rejects.toThrow("still starting");

    run.resolve(true);
    await started;
    expect(context.javaWeaver).toBe(engine);
    expect(calls).toEqual(["run"]);
  });

  it("ends the run once, after a start in progress, even if that start fails", async () => {
    const { calls, context, run } = createFakeSession();

    const started = context.start();
    const closed = Promise.all([context.shutdown(), context.shutdown()]);
    expect(calls).toEqual(["run"]);

    run.reject(new Error("parse failed"));
    await expect(started).rejects.toThrow("parse failed");
    await closed;
    expect(calls).toEqual(["run", "end"]);
    await expect(context.start()).rejects.toThrow("closed Weaver context");
  });
});

describe("WeaverContext compatibility default", () => {
  it("rejects replacing an active default context", async () => {
    const currentContext = getCurrentWeaverContext();
    const replacement = new WeaverContext(
      undefined as unknown as JavaClasses.WeaverEngine,
      undefined as unknown as JavaClasses.DataStore,
      config,
    );

    expect(() => setDefaultWeaverContext(replacement)).toThrow(
      "Use Weaver.createContext() for concurrent sessions",
    );
    expect(getCurrentWeaverContext()).toBe(currentContext);

    await replacement.shutdown();
  });
});
