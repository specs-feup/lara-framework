import { spawnSync } from "node:child_process";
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

it.each([
  ["process.exit(0)", 0],
  ["process.exit(3)", 3],
  ["process.kill(process.pid, 'SIGKILL')", 1],
])("exits with its script's result: %s", (ending, expected) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "lara-launcher-exit-"));
  try {
    const worker = path.join(folder, "worker.mjs");
    fs.writeFileSync(worker, `process.once("message", () => ${ending});`);
    const cli = path.join(folder, "cli.mjs");
    fs.writeFileSync(cli, `
      import WeaverLauncher from ${JSON.stringify(new URL("./WeaverLauncher.ts", import.meta.url).href)};
      await new WeaverLauncher({
        weaverName: "test",
        weaverPrettyName: "Test",
        weaverFileName: ${JSON.stringify(pathToFileURL(worker).href)},
        jarPath: "",
        javaWeaverQualifiedName: "",
      }).execute(["script.js"]);
    `);

    // A launcher that never exits is killed by the timeout and has a null status
    const { status } = spawnSync(process.execPath, [cli], { timeout: 10_000 });
    expect(status).toBe(expected);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
