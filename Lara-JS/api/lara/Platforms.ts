import JavaTypes from "./util/JavaTypes.ts";
import { ExecutionLocal } from "./util/ExecutionContext.ts";

/** Platform forced by setLinux() and friends, per execution. */
const customPlatform = new ExecutionLocal<string | undefined>(() => undefined);

/**
 * Information about the current platform (e.g., if it is Linux, Windows or Mac)
 *
 */
export default class Platforms {
  private static LINUX = "linux";
  private static UNIX = "unix";
  private static WINDOWS = "windows";
  private static MAC = "mac";

  static isWindows(): boolean {
    return (
      Platforms.testCustomPlatform(Platforms.WINDOWS) ??
      (JavaTypes.SpecsPlatforms.isWindows() as boolean)
    );
  }

  static isLinux(): boolean {
    return (
      Platforms.testCustomPlatform(Platforms.LINUX) ??
      (JavaTypes.SpecsPlatforms.isLinux() as boolean)
    );
  }

  static isUnix(): boolean {
    return (
      Platforms.testCustomPlatform(Platforms.UNIX) ??
      (JavaTypes.SpecsPlatforms.isUnix() as boolean)
    );
  }

  static isMac(): boolean {
    return (
      Platforms.testCustomPlatform(Platforms.MAC) ??
      (JavaTypes.SpecsPlatforms.isMac() as boolean)
    );
  }

  static getPlatformName(): string {
    return JavaTypes.SpecsPlatforms.getPlatformName() as string;
  }

  static setLinux() {
    customPlatform.set(Platforms.LINUX);
  }

  static setWindows() {
    customPlatform.set(Platforms.WINDOWS);
  }

  static setMac() {
    customPlatform.set(Platforms.MAC);
  }

  private static testCustomPlatform(platform?: string) {
    const current = customPlatform.get();
    if (current === undefined) {
      return undefined;
    }

    return current === platform;
  }

  /**
   * If platform has been previously set to a custom one, resets setting. Otherwise, does nothing.
   */
  static setCurrent() {
    customPlatform.set(undefined);
  }
}
