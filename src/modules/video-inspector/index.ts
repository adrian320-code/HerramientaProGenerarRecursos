import { execFile } from "node:child_process";
import { mkdtemp, readFile, realpath, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

const MAX_FRAMES = 8;
const DEFAULT_FRAMES = 6;
const MAX_WIDTH = 640;
const DEFAULT_WIDTH = 480;
const MAX_SUGGESTED_CUTS = 80;
const EXEC_MAX_BUFFER = 8 * 1024 * 1024;
const FFMPEG_INSTALL_MESSAGE =
  "Instala FFmpeg desde https://ffmpeg.org/download.html y añade su carpeta bin al PATH para que ffmpeg y ffprobe estén disponibles.";

export interface VideoProbeResult {
  durationSeconds: number;
  width: number;
  height: number;
  fps: number | null;
  suggestedCutTimestampsSeconds: number[];
}

export interface ExtractVideoFramesOptions {
  filePath: string;
  startSeconds?: number;
  endSeconds?: number;
  maxFrames?: number;
  width?: number;
}

export interface VideoFrame {
  timestampSeconds: number;
  mimeType: "image/jpeg";
  dataBase64: string;
}

interface FfprobeStream {
  codec_type?: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  duration?: string;
}

interface FfprobeMetadata {
  format?: { duration?: string };
  streams?: FfprobeStream[];
}

export async function probeVideo(filePath: string): Promise<VideoProbeResult> {
  const resolvedPath = await resolveWorkspaceFile(filePath);
  const metadata = await readVideoMetadata(resolvedPath);
  const keyframeOutput = await runMediaCommand("ffprobe", [
    "-v", "error",
    "-select_streams", "v:0",
    "-skip_frame", "nokey",
    "-show_entries", "frame=best_effort_timestamp_time",
    "-of", "csv=p=0",
    resolvedPath
  ]);
  const suggestedCutTimestampsSeconds = selectSuggestedCuts(
    keyframeOutput,
    metadata.durationSeconds
  );

  return {
    durationSeconds: metadata.durationSeconds,
    width: metadata.width,
    height: metadata.height,
    fps: metadata.fps,
    suggestedCutTimestampsSeconds
  };
}

export async function extractVideoFrames(
  options: ExtractVideoFramesOptions
): Promise<VideoFrame[]> {
  const resolvedPath = await resolveWorkspaceFile(options.filePath);
  const metadata = await readVideoMetadata(resolvedPath);
  const startSeconds = options.startSeconds ?? 0;
  const requestedEndSeconds = options.endSeconds ?? metadata.durationSeconds;

  if (!Number.isFinite(startSeconds) || startSeconds < 0) {
    throw new Error("startSeconds must be a finite, non-negative number.");
  }
  if (!Number.isFinite(requestedEndSeconds) || requestedEndSeconds < 0) {
    throw new Error("endSeconds must be a finite, non-negative number.");
  }
  if (startSeconds >= metadata.durationSeconds) {
    throw new Error("startSeconds must be less than the video duration.");
  }

  const endSeconds = Math.min(requestedEndSeconds, metadata.durationSeconds);
  if (endSeconds <= startSeconds) {
    throw new Error("endSeconds must be greater than startSeconds.");
  }

  const maxFrames = clampInteger(options.maxFrames, DEFAULT_FRAMES, 1, MAX_FRAMES, "maxFrames");
  const width = clampInteger(options.width, DEFAULT_WIDTH, 1, MAX_WIDTH, "width");
  const intervalSeconds = endSeconds - startSeconds;
  const availableFrames = metadata.fps === null
    ? maxFrames
    : Math.max(1, Math.floor(intervalSeconds * metadata.fps));
  const frameCount = Math.min(maxFrames, availableFrames);
  const directory = await mkdtemp(join(tmpdir(), "video-inspector-"));

  try {
    const frames: VideoFrame[] = [];
    for (let index = 0; index < frameCount; index += 1) {
      const timestampSeconds = startSeconds
        + intervalSeconds * ((index + 0.5) / frameCount);
      const outputPath = join(directory, `frame-${index}.jpg`);
      await runMediaCommand("ffmpeg", [
        "-hide_banner",
        "-loglevel", "error",
        "-ss", timestampSeconds.toFixed(3),
        "-i", resolvedPath,
        "-frames:v", "1",
        "-vf", `scale=${width}:-2:flags=lanczos`,
        "-q:v", "5",
        "-y", outputPath
      ]);

      let image: Buffer;
      try {
        image = await readFile(outputPath);
      } catch (error) {
        if (getErrorCode(error) === "ENOENT") {
          throw new Error(`ffmpeg did not extract a frame at ${timestampSeconds.toFixed(1)} seconds.`);
        }
        throw new Error(`Could not read the extracted frame: ${getErrorMessage(error)}`);
      }

      frames.push({
        timestampSeconds: Number(timestampSeconds.toFixed(3)),
        mimeType: "image/jpeg",
        dataBase64: image.toString("base64")
      });
    }

    return frames;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function resolveWorkspaceFile(filePath: string): Promise<string> {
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
      throw new Error(`Video file does not exist: ${filePath}`);
    }
    throw new Error(`Could not resolve video file "${filePath}": ${getErrorMessage(error)}`);
  }
  assertPathInsideWorkspace(workspaceRoot, resolvedPath);

  const fileStats = await stat(resolvedPath);
  if (!fileStats.isFile()) {
    throw new Error(`Video path is not a file: ${filePath}`);
  }
  return resolvedPath;
}

function assertPathInsideWorkspace(workspaceRoot: string, candidatePath: string): void {
  const pathFromWorkspace = relative(workspaceRoot, candidatePath);
  const escapesWorkspace = pathFromWorkspace === ".."
    || pathFromWorkspace.startsWith(`..${sep}`)
    || isAbsolute(pathFromWorkspace);
  if (escapesWorkspace) {
    throw new Error("Video files must be inside the current workspace.");
  }
}

async function readVideoMetadata(filePath: string): Promise<{
  durationSeconds: number;
  width: number;
  height: number;
  fps: number | null;
}> {
  const output = await runMediaCommand("ffprobe", [
    "-v", "error",
    "-select_streams", "v:0",
    "-show_entries", "format=duration:stream=codec_type,width,height,avg_frame_rate,r_frame_rate,duration",
    "-of", "json",
    filePath
  ]);

  let metadata: FfprobeMetadata;
  try {
    metadata = JSON.parse(output) as FfprobeMetadata;
  } catch {
    throw new Error("ffprobe returned invalid video metadata.");
  }

  const stream = metadata.streams?.find((candidate) => candidate.codec_type === "video")
    ?? metadata.streams?.[0];
  const durationSeconds = parseFiniteNumber(metadata.format?.duration)
    ?? parseFiniteNumber(stream?.duration);
  const width = stream?.width;
  const height = stream?.height;

  if (durationSeconds === null || durationSeconds <= 0) {
    throw new Error("ffprobe could not determine a valid video duration.");
  }
  if (typeof width !== "number" || !Number.isInteger(width) || width <= 0
    || typeof height !== "number" || !Number.isInteger(height) || height <= 0) {
    throw new Error("ffprobe could not determine the video resolution.");
  }

  return {
    durationSeconds,
    width,
    height,
    fps: parseFrameRate(stream?.avg_frame_rate) ?? parseFrameRate(stream?.r_frame_rate)
  };
}

function parseFiniteNumber(value: string | undefined): number | null {
  if (value === undefined) return null;
  const number = Number.parseFloat(value);
  return Number.isFinite(number) ? number : null;
}

function parseFrameRate(value: string | undefined): number | null {
  if (value === undefined || value.length === 0) return null;
  const [numeratorText = "", denominatorText = "1"] = value.split("/");
  const numerator = Number.parseFloat(numeratorText);
  const denominator = Number.parseFloat(denominatorText);
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return null;
  }
  const fps = numerator / denominator;
  return Number.isFinite(fps) && fps > 0 ? fps : null;
}

function selectSuggestedCuts(output: string, durationSeconds: number): number[] {
  const timestamps = [...new Set(
    output
      .split(/\r?\n/)
      .map((line) => Number.parseFloat(line.trim()))
      .filter((timestamp) => Number.isFinite(timestamp) && timestamp > 0 && timestamp < durationSeconds)
      .map((timestamp) => Number(timestamp.toFixed(3)))
  )].sort((first, second) => first - second);

  if (timestamps.length <= MAX_SUGGESTED_CUTS) return timestamps;
  const stride = (timestamps.length - 1) / (MAX_SUGGESTED_CUTS - 1);
  return Array.from(
    { length: MAX_SUGGESTED_CUTS },
    (_, index) => timestamps[Math.round(index * stride)]!
  );
}

function clampInteger(
  value: number | undefined,
  defaultValue: number,
  minimum: number,
  maximum: number,
  name: string
): number {
  if (value === undefined) return defaultValue;
  if (!Number.isFinite(value)) {
    throw new Error(`${name} must be a finite number.`);
  }
  return Math.min(maximum, Math.max(minimum, Math.floor(value)));
}

function getErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
  return typeof error.code === "string" ? error.code : undefined;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function runMediaCommand(command: "ffmpeg" | "ffprobe", args: string[]): Promise<string> {
  return new Promise((resolvePromise, rejectPromise) => {
    execFile(
      command,
      args,
      { encoding: "utf8", maxBuffer: EXEC_MAX_BUFFER, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) {
          if (getErrorCode(error) === "ENOENT") {
            rejectPromise(new Error(`${command} was not found. ${FFMPEG_INSTALL_MESSAGE}`));
            return;
          }
          const details = stderr.trim() || error.message;
          rejectPromise(new Error(`${command} failed: ${details}`));
          return;
        }
        resolvePromise(stdout);
      }
    );
  });
}
