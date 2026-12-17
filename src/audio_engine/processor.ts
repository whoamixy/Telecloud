import { spawn } from "node:child_process";
import { cfg } from "@/lib/env";
import type { Plan } from "./quality";

let available: boolean | null = null;

function run(args: string[], timeoutMs: number): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve, reject) => {
    const p = spawn(cfg().ffmpegPath, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    const timer = setTimeout(() => p.kill("SIGKILL"), timeoutMs);
    p.stderr.on("data", (d) => {
      stderr = (stderr + d.toString()).slice(-4000);
    });
    p.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    p.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stderr });
    });
  });
}

export async function ffmpegAvailable(): Promise<boolean> {
  if (available !== null) return available;
  try {
    const r = await run(["-version"], 8000);
    available = r.code === 0;
  } catch {
    available = false;
  }
  return available;
}

/** Converts input → output according to the plan. The input file is never modified. */
export async function convertWithPlan(input: string, output: string, plan: Plan): Promise<void> {
  if (plan.action !== "convert") throw new Error("Plan does not require conversion");
  if (!(await ffmpegAvailable())) throw new Error("FFmpeg is not installed on the server");
  const args = ["-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-i", input, ...plan.ffmpegArgs, output];
  const r = await run(args, cfg().ffmpegTimeoutMs);
  if (r.code !== 0) throw new Error(`FFmpeg failed: ${r.stderr.trim().split("\n").slice(-3).join(" | ")}`);
}

export async function resizeImage(input: string, output: string, maxPx = 800): Promise<boolean> {
  if (!(await ffmpegAvailable())) return false;
  const r = await run(
    ["-nostdin", "-loglevel", "error", "-y", "-i", input, "-vf", `scale='min(${maxPx},iw)':-2`, "-frames:v", "1", "-q:v", "3", output],
    60000,
  );
  return r.code === 0;
}
