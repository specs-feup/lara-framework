import JavaTypes, {
  type JavaClasses,
} from "@specs-feup/lara/api/lara/util/JavaTypes.ts";
import { ExecutionLocal } from "@specs-feup/lara/api/lara/util/ExecutionContext.ts";
import fs from "fs";
import path from "path";
import { pathToFileURL } from "url";
import util from "util";
import { withWeaverSession } from "./weaverTestHelpers.ts";

let legacyScriptRun = 0;

/** Console output of the legacy script running in the current execution, if captured. */
const capturedOutput = new ExecutionLocal<string[] | undefined>(() => undefined);

const originalConsoleLog = console.log.bind(console) as (
  ...args: unknown[]
) => void;

// Concurrent legacy tests share the console, so output is routed by execution
console.log = ((...args: unknown[]) => {
  const output = capturedOutput.get();
  if (output === undefined) {
    originalConsoleLog(...args);
    return;
  }

  const [data, ...formatArguments] = args;
  if (data) {
    output.push(util.format(data, ...formatArguments));
  }
  output.push("\n");
}) as typeof console.log;

export class WeaverLegacyTester {
  protected readonly WORK_FOLDER: string = "weaver_test_output";

  private readonly basePackage: string;

  /**
   * Stores the datastore settings that should be applied to each isolated run.
   */
  private readonly datastoreSettings: Map<unknown, unknown> = new Map();
  /**
   * Whether to check the syntax of the woven code. Default is true.
   * TODO: This should be handled on the LARA level, but it is currently a Clava-specific setting.
   */
  protected checkWovenCodeSyntax: boolean;
  private _checkExpectedOutput: boolean;
  private srcPackage: string | null;
  private resultPackage: string | null;
  private resultsFile: string | null;
  private run: boolean;

  public constructor(basePackage: string) {
    this.basePackage = basePackage;
    this.checkWovenCodeSyntax = true;

    this.srcPackage = null;
    this.resultPackage = null;
    this.resultsFile = null;
    this.run = true;
    this._checkExpectedOutput = true;
  }

  public checkExpectedOutput(checkExpectedOutput: boolean) {
    this._checkExpectedOutput = checkExpectedOutput;

    return this;
  }

  public set(key: unknown, value: unknown = true) {
    this.datastoreSettings.set(key, value);

    return this;
  }

  /**
   *
   * @returns the previous value
   */
  public setCheckWovenCodeSyntax(checkWovenCodeSyntax: boolean) {
    this.checkWovenCodeSyntax = checkWovenCodeSyntax;

    return this;
  }

  public setResultPackage(resultPackage: string) {
    this.resultPackage = this.sanitizePackage(resultPackage);

    return this;
  }

  public setSrcPackage(srcPackage: string) {
    this.srcPackage = this.sanitizePackage(srcPackage);

    return this;
  }

  public doNotRun() {
    this.run = false;
    return this;
  }

  public setResultsFile(resultsFile: string): void {
    this.resultsFile = resultsFile;
  }

  private sanitizePackage(packageName: string): string {
    let sanitizedPackage: string = packageName;
    if (!sanitizedPackage.endsWith("/")) {
      sanitizedPackage += "/";
    }

    return sanitizedPackage;
  }

  private buildCodeResource(codeResourceName: string) {
    let filepath: string = this.basePackage;

    if (this.srcPackage != null) {
      filepath = path.join(filepath, this.srcPackage);
    }

    return path.join(filepath, codeResourceName);
  }

  public async test(
    laraResource: string,
    ...codeResources: string[]
  ): Promise<void> {
    if (!this.run) {
      console.info("Ignoring test, 'run' flag is not set");
      return;
    }

    const output: string[] = [];
    let outputRoot = "";

    await withWeaverSession(async (context, sessionOutputRoot) => {
      outputRoot = sessionOutputRoot;
      capturedOutput.set(output);

      const datastore = context.datastore;
      this.datastoreSettings.forEach((value, key) => {
        datastore.set(key, value);
      });

      const javaFiles: JavaClasses.List<JavaClasses.File> =
        new JavaTypes.ArrayList();

      for (const codeResource of codeResources) {
        const javaFile = new JavaTypes.File(
          this.buildCodeResource(codeResource),
        );
        if (!fs.existsSync(javaFile.getAbsolutePath())) {
          throw new Error(
            `Code resource '${codeResource}' does not exist at '${javaFile.getAbsolutePath()}'.`,
          );
        }
        javaFiles.add(javaFile);
      }

      datastore.set(
        JavaTypes.LaraiKeys.WORKSPACE_FOLDER,
        JavaTypes.FileList.newInstance(javaFiles),
      );

      await context.start();
      const scriptUrl = pathToFileURL(
        path.join(this.basePackage, laraResource),
      );
      scriptUrl.searchParams.set("vitestRun", String(legacyScriptRun++));
      await import(scriptUrl.href);
    });

    // Do not check expected output
    if (!this._checkExpectedOutput) {
      return;
    }

    let expectedResource: string = this.basePackage;
    if (this.resultPackage != null) {
      expectedResource = path.join(expectedResource, this.resultPackage);
    }

    const actualResultsFile: string = this.resultsFile ?? laraResource + ".txt";

    expectedResource = path.join(expectedResource, actualResultsFile);

    if (!fs.existsSync(expectedResource)) {
      const actualOutput = output.join("");
      console.info(
        "Could not find resource '" +
          expectedResource +
          "'. Actual output:\n" +
          actualOutput,
      );

      throw new Error("Expected outputs not found");
    }

    const actualOutput = output.join("").replaceAll(outputRoot, ".");

    expect(WeaverLegacyTester.normalize(actualOutput)).toEqual(
      WeaverLegacyTester.normalize(
        fs
          .readFileSync(expectedResource, "utf8")
          .replaceAll(`/**** File '${this.WORK_FOLDER}/`, "/**** File '"),
      ),
    );
  }

  /**
   * Normalizes endlines
   */
  private static normalize(string: string): string {
    return JavaTypes.SpecsStrings.normalizeFileContents(string, true);
  }
}
