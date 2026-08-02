import fs from "node:fs";
import path from "node:path";
import DataStore from "./DataStore.ts";

describe("DataStore", () => {
  it("uses a private temporary path for every copy", async () => {
    const savedPaths: string[] = [];
    const store = Object.create(DataStore.prototype) as DataStore;

    store.save = (fileOrBaseFolder) => {
      savedPaths.push(fileOrBaseFolder.toString());
    };
    store.load = () => store;

    await Promise.all([
      Promise.resolve().then(() => DataStore.prototype.copy.call(store)),
      Promise.resolve().then(() => DataStore.prototype.copy.call(store)),
    ]);

    expect(new Set(savedPaths).size).toBe(2);
    expect(savedPaths.every((savedPath) => !fs.existsSync(path.dirname(savedPath)))).toBe(
      true,
    );
  });
});
