/* One desk at a time (V, 2026-12-07: "make sure that startup kills all orphaned processes and just keeps one").
   `npm run desk` first stops every other desk running on this machine: a node process whose command line runs
   tools/blog/desk/desk.ts. Only node processes are looked at, so an editor with desk.ts open, or the shell npm runs
   the desk in, is never touched. A desk stopped so leaves its worktrees for the sweep that follows (its pid is gone),
   and the new desk takes the first port again, so http://127.0.0.1:8095 stays the desk's address. */
import { execFile } from 'node:child_process';

export interface Proc {
  pid: number;
  cmd: string;
}
export const DESK_SCRIPT = 'tools/blog/desk/desk.ts';

/** Node's processes in what the system lists: Windows is asked for node.exe alone, "pid<TAB>command line" a line
 *  (a process of another user shows none); ps lists every process, and the node ones are kept. */
export function parseProcesses(out: string, platform: NodeJS.Platform): Proc[] {
  const procs: Proc[] = [];
  for (const line of out.split(/\r?\n/)) {
    const m = platform === 'win32' ? /^(\d+)\t(.*)$/.exec(line) : /^\s*(\d+)\s+(.*)$/.exec(line);
    const cmd = m?.[2].trim();
    if (!m || !cmd) continue;
    if (platform !== 'win32' && !/^node(js)?$/i.test(path0(cmd))) continue;
    procs.push({ pid: Number(m[1]), cmd });
  }
  return procs;
}
/** A command line's words, a quoted one as one word, without its quotes. */
const words = (cmd: string) => (cmd.match(/"[^"]*"|[^\s"]+/g) ?? []).map((w) => w.replace(/^"(.*)"$/, '$1'));
/** The name of the program a command line runs. */
const path0 = (cmd: string) => (words(cmd)[0] ?? '').replace(/\\/g, '/').split('/').pop()!.replace(/\.exe$/i, '');

/** The desks among node's processes: one runs the desk's script (a word that is it, or a path ending in it), and is
 *  not this process. */
export function desksAmong(procs: Proc[], self: number, script = DESK_SCRIPT): number[] {
  return procs.filter((p) => p.pid !== self && words(p.cmd).some((w) => {
    const s = w.replace(/\\/g, '/');
    return s === script || s.endsWith(`/${script}`);
  })).map((p) => p.pid);
}

/** Node's processes on this machine, with their command lines. */
export async function nodeProcesses(): Promise<Proc[]> {
  const [cmd, args] = process.platform === 'win32'
    ? ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      "[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-CimInstance Win32_Process -Filter 'Name=''node.exe''' | ForEach-Object { [string]$_.ProcessId + [char]9 + $_.CommandLine }"]]
    : ['ps', ['ax', '-o', 'pid=,args=']];
  const out = await new Promise<string>((resolve, reject) => {
    execFile(cmd, args, { windowsHide: true, timeout: 30_000, maxBuffer: 16 << 20 }, (e, stdout) => (e ? reject(e) : resolve(stdout)));
  });
  return parseProcesses(out, process.platform);
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
};
async function goneWithin(pid: number, ms: number): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end;) {
    if (!alive(pid)) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return !alive(pid);
}

/** Every other desk on this machine, stopped: asked to end, then made to. What could not be done is said; a desk
 *  that cannot list the processes says so and starts anyway. */
export async function stopOtherDesks(o: { self?: number; script?: string; list?: () => Promise<Proc[]> } = {}): Promise<{ stopped: number[]; said?: string }> {
  let procs: Proc[];
  try {
    procs = await (o.list ?? nodeProcesses)();
  } catch (e) {
    return { stopped: [], said: `could not look for other desks (${(e as Error).message.split('\n')[0]})` };
  }
  const stopped: number[] = [];
  const failed: string[] = [];
  for (const pid of desksAmong(procs, o.self ?? process.pid, o.script)) {
    try {
      process.kill(pid);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ESRCH') failed.push(`process ${pid} (${(e as NodeJS.ErrnoException).code})`);
      continue;
    }
    if (!(await goneWithin(pid, 5000))) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // gone meanwhile
      }
    }
    if (await goneWithin(pid, 2000)) stopped.push(pid);
    else failed.push(`process ${pid} (still running)`);
  }
  return failed.length ? { stopped, said: `could not stop the desk running as ${failed.join(', ')}` } : { stopped };
}
