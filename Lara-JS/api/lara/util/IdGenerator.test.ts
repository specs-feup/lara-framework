import IdGenerator, { IdGeneratorClass } from "./IdGenerator.ts";
import {
  createExecutionContext,
  runWithExecutionContext,
} from "./ExecutionContext.ts";
import { getCurrentWeaverContext } from "../../../code/WeaverContext.ts";

describe("IdGenerator", () => {
  afterEach(() => {
    IdGenerator.idCounter.clear();
  });

  describe("IdGenerator", () => {
    it("should generate ids with the correct sequence", () => {
      const id1 = IdGenerator.next("test");
      const id2 = IdGenerator.next("test");
      expect(id1).toBe("test0");
      expect(id2).toBe("test1");
    });

    it("binds the compatibility facade to the default Weaver context", () => {
      const weaverContext = getCurrentWeaverContext();

      expect(IdGenerator.idCounter).toBe(
        weaverContext.execution.idGenerator.idCounter,
      );
    });

    it("keeps the compatibility facade isolated across interleaved contexts", async () => {
      const contexts = [
        createExecutionContext(new IdGeneratorClass()),
        createExecutionContext(new IdGeneratorClass()),
      ];

      const results = await Promise.all(
        contexts.map((context) =>
          runWithExecutionContext(context, async () => {
            const ids = [IdGenerator.next("parallel")];
            await new Promise<void>((resolve) => setImmediate(resolve));
            ids.push(IdGenerator.next("parallel"));
            return ids;
          }),
        ),
      );

      expect(results).toEqual([
        ["parallel0", "parallel1"],
        ["parallel0", "parallel1"],
      ]);
    });
  });

  describe("IdGeneratorClass", () => {
    it("should generate a unique id without a key", () => {
      const idGenerator = new IdGeneratorClass();
      const id1 = idGenerator.next();
      const id2 = idGenerator.next();
      expect(id1).not.toEqual(id2);
    });

    it("should generate a unique id with a key", () => {
      const idGenerator = new IdGeneratorClass();
      const id1 = idGenerator.next("test");
      const id2 = idGenerator.next("test");
      expect(id1).not.toEqual(id2);
    });

    it("should generate ids with the correct key", () => {
      const idGenerator = new IdGeneratorClass();
      const id = idGenerator.next("test");
      expect(id.startsWith("test")).toBe(true);
    });

    it("should generate ids with the correct sequence", () => {
      const idGenerator = new IdGeneratorClass();
      const id1 = idGenerator.next("test");
      const id2 = idGenerator.next("test");
      expect(id1).toBe("test0");
      expect(id2).toBe("test1");
    });
  });
});
