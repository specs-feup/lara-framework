import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Writable } from "node:stream";
import { pathToFileURL } from "node:url";
import { vi } from "vitest";
import WeaverLauncher from "./WeaverLauncher.ts";

it("routes each fork's stdout and stderr to its own streams", async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "lara-launcher-output-"));
  const worker = path.join(folder, "worker.mjs");
  fs.writeFileSync(worker, `
    import { spawnSync } from "node:child_process";
    process.once("message", ({ config }) => {
      const name = config.weaverName;
      process.stdout.write(name + " stdout\\n");
      const result = spawnSync(process.execPath, [
        "-e", "process.stderr.write(process.argv[1])", name + " stderr\\n",
      ], { stdio: "inherit" });
      process.disconnect();
      process.exitCode = result.status;
    });
  `);

  const reports = ["first", "second"].map((name) => {
    const output = { stdout: "", stderr: "" };
    const stream = (key: keyof typeof output) => new Writable({
      write(chunk, _encoding, done) {
        output[key] += chunk.toString();
        done();
      },
    });
    const launcher = new WeaverLauncher({
      weaverName: name,
      weaverPrettyName: name,
      weaverFileName: pathToFileURL(worker).href,
      jarPath: "",
      javaWeaverQualifiedName: "",
    }, { stdout: stream("stdout"), stderr: stream("stderr") });

    return { name, launcher, output };
  });

  try {
    await Promise.all(reports.map(({ launcher }) => launcher.execute([])));
    await vi.waitFor(() => {
      for (const { name, output } of reports) {
        expect(output).toEqual({
          stdout: name + " stdout\n",
          stderr: name + " stderr\n",
        });
      }
    }, { timeout: 10_000 });
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
