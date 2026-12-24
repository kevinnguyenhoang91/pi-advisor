import { spawn } from "node:child_process";
import { once } from "node:events";

type BrowserCommand = [file: string, ...args: string[]];

export const browserCommands = (
  url: string,
  platform: NodeJS.Platform = process.platform,
  wsl = Boolean(process.env.WSL_DISTRO_NAME)
): BrowserCommand[] => {
  if (platform === "darwin") {
    return [["open", url]];
  }

  if (platform === "win32") {
    return [["rundll32", "url.dll,FileProtocolHandler", url]];
  }

  return wsl
    ? [
        ["wslview", url],
        ["explorer.exe", url],
        ["xdg-open", url],
      ]
    : [["xdg-open", url]];
};

/** Resolves true once a launcher starts; it cannot confirm that a page opened. */
export const openBrowser = async (url: string): Promise<boolean> => {
  for (const [file, ...args] of browserCommands(url)) {
    try {
      const child = spawn(file, args, { detached: true, stdio: "ignore" });
      await once(child, "spawn");
      child.unref();

      return true;
    } catch {
      continue;
    }
  }

  return false;
};
