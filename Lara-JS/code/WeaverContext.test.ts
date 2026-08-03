import type WeaverConfiguration from "./WeaverConfiguration.ts";
import {
  getCurrentWeaverContext,
  setDefaultWeaverContext,
  WeaverContext,
} from "./WeaverContext.ts";
import type { JavaClasses } from "../api/lara/util/JavaTypes.ts";

describe("WeaverContext compatibility default", () => {
  it("rejects replacing an active default context", () => {
    const currentContext = getCurrentWeaverContext();
    const replacement = new WeaverContext(
      undefined as unknown as JavaClasses.WeaverEngine,
      undefined as unknown as JavaClasses.DataStore,
      {
        weaverName: "test",
        weaverPrettyName: "Test",
        jarPath: "",
        javaWeaverQualifiedName: "test.Weaver",
      } satisfies WeaverConfiguration,
    );

    expect(() => setDefaultWeaverContext(replacement)).toThrow(
      "Use Weaver.createContext() for concurrent sessions",
    );
    expect(getCurrentWeaverContext()).toBe(currentContext);

    replacement.shutdown();
  });
});
