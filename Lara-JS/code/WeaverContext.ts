import { AsyncLocalStorage } from "node:async_hooks";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import java from "java";
import type WeaverMessageFromLauncher from "./WeaverMessageFromLauncher.ts";
import type WeaverConfiguration from "./WeaverConfiguration.ts";
import {
  createExecutionContext,
  enterExecutionContext,
  runWithExecutionContext,
  setDefaultExecutionContext,
  type LaraExecutionContext,
} from "../api/lara/util/ExecutionContext.ts";
import IdGenerator, {
  IdGeneratorClass,
} from "../api/lara/util/IdGenerator.ts";
import type { JavaClasses } from "../api/lara/util/JavaTypes.ts";

java.asyncOptions = {
  asyncSuffix: "Async",
  syncSuffix: "",
  promiseSuffix: "P",
};

export class WeaverContext {
  public readonly javaWeaver: JavaClasses.WeaverEngine;
  public readonly datastore: JavaClasses.DataStore;
  public readonly config: WeaverConfiguration;
  public readonly execution: LaraExecutionContext;

  private started = false;
  private closed = false;

  public constructor(
    javaWeaver: JavaClasses.WeaverEngine,
    datastore: JavaClasses.DataStore,
    config: WeaverConfiguration,
  ) {
    this.javaWeaver = javaWeaver;
    this.datastore = datastore;
    this.config = config;
    this.execution = createExecutionContext(new IdGeneratorClass());
  }

  public start(): void {
    this.assertOpen();
    this.javaWeaver.run(this.datastore);
    this.started = true;
  }

  public runSources(fileNames: string[], sourceCodes: string[]): void {
    this.assertOpen();
    this.javaWeaver.run(fileNames, sourceCodes, this.datastore);
    this.started = true;
  }

  public shutdown(): void {
    if (this.closed) {
      return;
    }

    try {
      if (this.started) {
        this.javaWeaver.end();
      }
    } finally {
      this.started = false;
      this.closed = true;
    }
  }

  public isStarted(): boolean {
    return this.started;
  }

  public isClosed(): boolean {
    return this.closed;
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new Error("Cannot use a closed Weaver context.");
    }
  }
}

const activeContext = new AsyncLocalStorage<WeaverContext>();
let defaultContext: WeaverContext | undefined;

type CompatibilityGlobal = {
  javaWeaver: JavaClasses.WeaverEngine;
};

let compatibilityFallback: CompatibilityGlobal | undefined;
let compatibilityGlobalInstalled = false;

let javaEnvironmentPromise: Promise<void> | undefined;
let javaEnvironmentJars: string[] = [];

export function getCurrentWeaverContext(): WeaverContext {
  const context = activeContext.getStore() ?? defaultContext;
  if (context === undefined) {
    throw new Error(
      "No active Weaver context. Start a weaver before using the Lara API.",
    );
  }

  return context;
}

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
  setDefaultExecutionContext(context?.execution);
  setCompatibilityGlobal(context);
}

export function clearDefaultWeaverContext(context: WeaverContext): void {
  if (defaultContext === context) {
    setDefaultWeaverContext(undefined);
  }
}

export function runWithWeaverContext<T>(
  context: WeaverContext,
  callback: () => T,
): T {
  return activeContext.run(context, () =>
    runWithExecutionContext(context.execution, callback),
  );
}

export function enterWeaverContext(context: WeaverContext): void {
  activeContext.enterWith(context);
  enterExecutionContext(context.execution);
}

function setCompatibilityGlobal(context: WeaverContext | undefined): void {
  // Kept for consumers that used the old internal escape hatch. Resolve reads
  // through the same context as the public static API, so old consumers do not
  // accidentally observe the last-created Weaver during interleaved runs.
  compatibilityFallback =
    context === undefined ? undefined : { javaWeaver: context.javaWeaver };

  if (compatibilityGlobalInstalled) {
    return;
  }

  const globalObject = globalThis as typeof globalThis & {
    __hidden?: CompatibilityGlobal;
  };
  const existingDescriptor = Object.getOwnPropertyDescriptor(
    globalObject,
    "__hidden",
  );

  if (existingDescriptor?.configurable === false) {
    globalObject.__hidden = compatibilityFallback;
    return;
  }

  Object.defineProperty(globalObject, "__hidden", {
    configurable: true,
    enumerable: existingDescriptor?.enumerable ?? false,
    get(): CompatibilityGlobal | undefined {
      const currentContext = activeContext.getStore() ?? defaultContext;
      return currentContext === undefined
        ? compatibilityFallback
        : { javaWeaver: currentContext.javaWeaver };
    },
    set(value: CompatibilityGlobal | undefined): void {
      compatibilityFallback = value;
    },
  });
  compatibilityGlobalInstalled = true;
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

  await runWithWeaverContext(context, async () => {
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

/**
 * Resets the fallback JavaScript singleton state used outside a Weaver
 * context. This is mainly useful for test-process teardown.
 */
export function resetDefaultExecutionState(): void {
  IdGenerator.reset();
}
