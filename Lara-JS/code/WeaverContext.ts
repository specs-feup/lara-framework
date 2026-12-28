import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import java from "java";
import type WeaverMessageFromLauncher from "./WeaverMessageFromLauncher.ts";
import type WeaverConfiguration from "./WeaverConfiguration.ts";
import {
  currentExecution,
  LaraExecution,
  setDefaultExecution,
} from "../api/lara/util/ExecutionContext.ts";
import type { JavaClasses } from "../api/lara/util/JavaTypes.ts";

java.asyncOptions = {
  asyncSuffix: "Async",
  syncSuffix: "",
  promiseSuffix: "P",
};

/**
 * One weaver session: a Java engine, the options it runs with, and the Lara state of the
 * scripts that use it. A session is a {@link LaraExecution}, so inside `run()` the static Lara
 * API resolves to this session's engine and state.
 *
 * Sessions in one process share the JVM and its classpath. Starting and ending a run is done on a
 * Java thread, so other sessions make progress meanwhile. AST queries stay synchronous.
 *
 * The engine copies `datastore` when a run starts, so later changes apply to the next run.
 */
export class WeaverContext extends LaraExecution {
  public readonly datastore: JavaClasses.DataStore;
  public readonly config: WeaverConfiguration;

  readonly #engine: JavaClasses.WeaverEngine;
  /** The lifecycle call that currently owns the engine. */
  #pending?: Promise<unknown>;
  #closing?: Promise<void>;
  #started = false;

  public constructor(
    javaWeaver: JavaClasses.WeaverEngine,
    datastore: JavaClasses.DataStore,
    config: WeaverConfiguration,
  ) {
    super();
    this.#engine = javaWeaver;
    this.datastore = datastore;
    this.config = config;
  }

  /**
   * The Java engine of this session. Throws while the session is starting or shutting down, when
   * another thread is using it; a missing `await` fails here instead of reading a partial AST.
   */
  public get javaWeaver(): JavaClasses.WeaverEngine {
    if (this.#pending !== undefined) {
      throw new Error(
        "The Weaver session is still starting or shutting down. Await start(), runSources() or shutdown() first.",
      );
    }

    return this.#engine;
  }

  /** Starts a run over the sources configured in `datastore`. */
  public async start(): Promise<void> {
    await this.#startRun((engine) => engine.runP(this.datastore));
  }

  /** Starts a run over in-memory sources, written to a folder the run owns. */
  public async runSources(
    fileNames: string[],
    sourceCodes: string[],
  ): Promise<void> {
    await this.#startRun((engine) =>
      engine.runP(fileNames, sourceCodes, this.datastore),
    );
  }

  /** Ends the active run, if any, and closes the session, after any start in progress. Idempotent. */
  public shutdown(): Promise<void> {
    this.#closing ??= this.#close();
    return this.#closing;
  }

  /** Whether `shutdown()` was called. A closed session cannot start another run. */
  public isClosed(): boolean {
    return this.#closing !== undefined;
  }

  async #startRun(
    call: (engine: JavaClasses.WeaverEngine) => Promise<unknown>,
  ): Promise<void> {
    if (this.isClosed()) {
      throw new Error("Cannot use a closed Weaver context.");
    }

    await this.#useEngine(call);
  }

  async #close(): Promise<void> {
    // A failed start is reported to whoever started it
    await this.#pending?.catch(() => undefined);

    if (this.#started) {
      await this.#useEngine((engine) => engine.endP());
    }
  }

  async #useEngine(
    call: (engine: JavaClasses.WeaverEngine) => Promise<unknown>,
  ): Promise<void> {
    const engine = this.javaWeaver;
    this.#started = true;
    this.#pending = call(engine).finally(() => {
      this.#pending = undefined;
    });
    await this.#pending;
  }
}

let defaultContext: WeaverContext | undefined;

let javaEnvironmentPromise: Promise<void> | undefined;
let javaEnvironmentJars: string[] = [];

/**
 * The session of the caller: the one whose `run()` is active, else the launcher's default.
 */
export function getCurrentWeaverContext(): WeaverContext {
  const execution = currentExecution();
  const context = execution instanceof WeaverContext ? execution : defaultContext;
  if (context === undefined) {
    throw new Error(
      "No active Weaver context. Start a weaver before using the Lara API.",
    );
  }

  return context;
}

/**
 * Makes `context` the session seen outside any `run()`. There is at most one open default;
 * further sessions must be created with `Weaver.createContext()`.
 */
export function setDefaultWeaverContext(
  context: WeaverContext | undefined,
): void {
  if (
    context !== undefined &&
    defaultContext !== undefined &&
    defaultContext !== context &&
    !defaultContext.isClosed()
  ) {
    throw new Error(
      "A default Weaver context is already active. Use Weaver.createContext() for concurrent sessions.",
    );
  }

  defaultContext = context;
  setDefaultExecution(context);
}

export function clearDefaultWeaverContext(context: WeaverContext): void {
  if (defaultContext === context) {
    setDefaultWeaverContext(undefined);
  }
}

export async function createWeaverContext(
  config: WeaverConfiguration,
  args: WeaverMessageFromLauncher["args"] = { _: [], $0: "" },
): Promise<WeaverContext> {
  await setupJavaEnvironment(config.jarPath);

  const javaWeaverClass = java.import(
    config.javaWeaverQualifiedName,
  ) as JavaClasses.JavaClass;
  const javaWeaver = new javaWeaverClass() as JavaClasses.WeaverEngine;
  const datastore = await createDataStore(javaWeaver, args);
  const context = new WeaverContext(javaWeaver, datastore, config);

  // Side-effect modules load once per process, but configure every session
  await context.run(async () => {
    for (const specifier of config.importForSideEffects ?? []) {
      const imported = (await import(specifier)) as {
        configureWeaver?: (
          weaver: JavaClasses.WeaverEngine,
        ) => unknown | Promise<unknown>;
      };

      if (typeof imported.configureWeaver === "function") {
        await imported.configureWeaver(javaWeaver);
      }
    }
  });

  return context;
}

async function createDataStore(
  javaWeaver: JavaClasses.WeaverEngine,
  args: WeaverMessageFromLauncher["args"],
): Promise<JavaClasses.DataStore> {
  const JavaArrayList = java.import(
    "java.util.ArrayList",
  ) as JavaClasses.ArrayList;
  const JavaFile = java.import("java.io.File") as JavaClasses.File;
  const JavaFileList = java.import(
    "org.lara.interpreter.joptions.keys.FileList",
  ) as JavaClasses.FileList;
  const JavaLaraI = java.import("larai.LaraI") as JavaClasses.LaraI;
  const JavaLaraIDataStore = java.import(
    "org.lara.interpreter.joptions.config.interpreter.LaraIDataStore",
  ) as JavaClasses.JavaClass;
  const LaraiKeys = java.import(
    "org.lara.interpreter.joptions.config.interpreter.LaraiKeys",
  ) as JavaClasses.LaraiKeys;

  const isClassicCli =
    args.configClassic !== undefined && args.configClassic !== null;

  let datastore: JavaClasses.DataStore;
  if (isClassicCli) {
    assert(args.configClassic instanceof Array);

    const optionalDatastore = JavaLaraI.convertArgsToDataStore(
      args.configClassic,
      javaWeaver,
    );
    datastore = optionalDatastore.get() as JavaClasses.DataStore;

    if (datastore.get(LaraiKeys.SHOW_HELP)) {
      process.exit(0);
    }

    args.scriptFile = datastore.get(LaraiKeys.LARA_FILE).toString();
  } else {
    const JavaDataStore = java.import(
      "org.suikasoft.jOptions.Interfaces.DataStore",
    ) as JavaClasses.JavaClass;
    const storeDefinition = JavaLaraI.buildStoreDefinition(javaWeaver);

    datastore = (await JavaDataStore.newInstanceP(
      storeDefinition,
    )) as JavaClasses.DataStore;

    const fileList = new JavaArrayList();
    for (const arg of args._.slice(1)) {
      fileList.add(new JavaFile(arg));
    }

    datastore.set(LaraiKeys.LARA_FILE, new JavaFile("placeholderFileName"));
    datastore.set(LaraiKeys.WORKSPACE_FOLDER, JavaFileList.newInstance(fileList));
  }

  // This constructor applies Lara's system and local options to the isolated
  // datastore. It is intentionally created once per WeaverContext.
  new JavaLaraIDataStore(null, datastore, javaWeaver); // oxlint-disable-line no-new
  javaWeaver.setData(datastore);

  return datastore;
}

export async function setupJavaEnvironment(sourceDir: string): Promise<void> {
  const requestedJars = findJarFiles(sourceDir);

  if (javaEnvironmentPromise !== undefined) {
    const missingJars = requestedJars.filter(
      (jar) => !javaEnvironmentJars.includes(jar),
    );
    if (missingJars.length > 0) {
      throw new Error(
        "The Java runtime is already initialized and cannot load additional jars: " +
          missingJars.join(", "),
      );
    }

    await javaEnvironmentPromise;
    return;
  }

  javaEnvironmentJars = requestedJars;
  for (const jar of requestedJars) {
    if (!java.classpath.includes(jar)) {
      java.classpath.push(jar);
    }
  }

  javaEnvironmentPromise = (async () => {
    await java.ensureJvm();

    const JavaSpecsSystem = java.import(
      "pt.up.fe.specs.util.SpecsSystem",
    ) as JavaClasses.SpecsSystem;
    JavaSpecsSystem.programStandardInit();
  })();

  try {
    await javaEnvironmentPromise;
  } catch (error) {
    javaEnvironmentPromise = undefined;
    javaEnvironmentJars = [];
    throw error;
  }
}

function findJarFiles(sourceDir: string): string[] {
  const entries = fs.readdirSync(sourceDir, {
    recursive: true,
    encoding: "utf8",
  });

  return entries
    .filter((entry): entry is string => entry.endsWith(".jar"))
    .map((entry) => path.resolve(sourceDir, entry))
    .sort();
}
