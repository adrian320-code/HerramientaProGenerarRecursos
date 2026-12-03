import { realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

export async function resolveWorkspaceFilePath(
  filePath: string,
  resourceName: string
): Promise<string> {
  if (filePath.trim().length === 0) {
    throw new Error("filePath must not be empty.");
  }

  const workspaceRoot = await realpath(process.cwd());
  const candidatePath = resolve(workspaceRoot, filePath);
  assertPathInsideWorkspace(workspaceRoot, candidatePath);

  let resolvedPath: string;
  try {
    resolvedPath = await realpath(candidatePath);
  } catch (error) {
    if (getErrorCode(error) === "ENOENT") {
      throw new Error(`${resourceName} file does not exist: ${filePath}`);
    }
    throw new Error(`Could not resolve ${resourceName.toLowerCase()} file "${filePath}": ${getErrorMessage(error)}`);
  }
  assertPathInsideWorkspace(workspaceRoot, resolvedPath);

  const fileStats = await stat(resolvedPath);
  if (!fileStats.isFile()) {
    throw new Error(`${resourceName} path is not a file: ${filePath}`);
  }
  return resolvedPath;
}

export async function resolveWorkspaceOutputPath(
  filePath: string,
  resourceName: string
): Promise<string> {
  if (filePath.trim().length === 0) {
    throw new Error("outputPath must not be empty.");
  }

  const workspaceRoot = await realpath(process.cwd());
  const candidatePath = resolve(workspaceRoot, filePath);
  assertPathInsideWorkspace(workspaceRoot, candidatePath);

  let resolvedDirectory: string;
  try {
    resolvedDirectory = await realpath(dirname(candidatePath));
  } catch (error) {
    throw new Error(
      `Could not resolve ${resourceName.toLowerCase()} output directory for "${filePath}": ${getErrorMessage(error)}`
    );
  }
  assertPathInsideWorkspace(workspaceRoot, resolvedDirectory);

  const outputPath = join(resolvedDirectory, basename(candidatePath));
  assertPathInsideWorkspace(workspaceRoot, outputPath);
  return outputPath;
}

function assertPathInsideWorkspace(workspaceRoot: string, candidatePath: string): void {
  const pathFromWorkspace = relative(workspaceRoot, candidatePath);
  const escapesWorkspace = pathFromWorkspace === ".."
    || pathFromWorkspace.startsWith(`..${sep}`)
    || isAbsolute(pathFromWorkspace);
  if (escapesWorkspace) {
    throw new Error("Files must be inside the current workspace.");
  }
}

function getErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
  return typeof error.code === "string" ? error.code : undefined;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
