export const script = (code: string) => ({ executable: process.execPath, args: ["-e", code] });

export function processExists(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

const selfEnd = "setTimeout(() => process.exit(0), 55_000);";
const grandchildEnd = `setInterval(() => {}, 1000); ${selfEnd}`;

export function withGrandchild(pidFile: string): string {
  return [
    "const { spawn } = require('node:child_process');",
    `const c = spawn(process.execPath, ['-e', '${grandchildEnd}'], { stdio: 'ignore' });`,
    `require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(c.pid));`,
    "setInterval(() => {}, 1000);",
    selfEnd,
  ].join("\n");
}

export async function waitFor(condition: () => boolean, deadlineMs: number): Promise<boolean> {
  const end = Date.now() + deadlineMs;
  while (Date.now() < end) {
    if (condition()) return true;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return condition();
}

export function exitingWithGrandchild(pidFile: string): string {
  return [
    "const { spawn } = require('node:child_process');",
    `const c = spawn(process.execPath, ['-e', '${grandchildEnd}'], { stdio: ['ignore', 'inherit', 'inherit'] });`,
    `require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, process.pid + ' ' + c.pid);`,
    "process.exit(0);",
  ].join("\n");
}
