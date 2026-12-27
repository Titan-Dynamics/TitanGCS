/**
 * Ends a program this started, with what that started in turn.
 *
 * On Windows a simulator that has rebooted is another program under the first. ArduPilot's SITL reboots by exec (AP_HAL_SITL
 * Scheduler::reboot), and Cygwin's exec, where what started the program is no Cygwin program, starts the new one and leaves the
 * old one waiting for it (winsup/cygwin/spawn.cc, _P_OVERLAY). Ending the first alone leaves the simulator running, with its
 * ports and with the pipes this reads, so that the first is never seen to close. TP SITL.Layout.cs KillSimulators ends the first
 * only.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'

/** it runs: its number is still its own */
const runs = (child: ChildProcess): child is ChildProcess & { pid: number } => child.pid !== undefined && child.exitCode === null && child.signalCode === null
const tree = (pid: number): string[] => ['/pid', String(pid), '/T', '/F']

export function end(child: ChildProcess, force = false): void {
  if (process.platform !== 'win32' || !runs(child)) return void child.kill(force ? 'SIGKILL' : undefined)
  // by force, which is all kill() has there too
  spawn('taskkill', tree(child.pid), { stdio: 'ignore', windowsHide: true }).once('error', () => child.kill())
}
/** The same before anything else happens, for when this program itself ends. */
export function endNow(child: ChildProcess): void {
  if (process.platform === 'win32' && runs(child)) try { spawnSync('taskkill', tree(child.pid), { stdio: 'ignore', windowsHide: true }) } catch { /* then the first alone, below */ }
  child.kill('SIGKILL')
}
