import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import type {
  NotebookErrorOutput,
  NotebookOutput,
  NotebookSecretSummary,
  PythonPackageInfo,
} from '../../frontend/shared/types.ts';

const RPC_PREFIX = '__FORGEBOX_RPC__:';
const WORKER_SCRIPT = path.resolve(process.cwd(), 'backend/python_runtime/kernel_worker.py');
const DEFAULT_PY_ENV = path.resolve(process.cwd(), '.forgebox_py_env');

interface PendingRequest {
  resolve: (value: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export interface PythonKernelExecutionResult {
  status: 'ok' | 'error';
  outputs: NotebookOutput[];
  durationMs: number;
  pythonVersion?: string;
}

class ManagedPythonKernel {
  readonly sessionKey: string;
  private child: ChildProcessWithoutNullStreams | null = null;
  private rl: readline.Interface | null = null;
  private pending = new Map<string, PendingRequest>();
  private reqCounter = 0;
  private readyPromise: Promise<void> | null = null;
  private _pythonVersion = '';
  private _pipAvailable = false;
  private _pid: number | null = null;
  private _alive = false;
  private _state: 'idle' | 'busy' | 'starting' | 'disconnected' | 'error' = 'disconnected';
  lastActivity = new Date().toISOString();

  constructor(sessionKey: string) {
    this.sessionKey = sessionKey;
  }

  get state() {
    return this._state;
  }

  get alive() {
    return this._alive;
  }

  get pythonVersion() {
    return this._pythonVersion;
  }

  get pipAvailable() {
    return this._pipAvailable;
  }

  get pid() {
    return this._pid;
  }

  async ensureStarted(): Promise<void> {
    if (this._alive && this.child && this.readyPromise) {
      return this.readyPromise;
    }
    this._state = 'starting';
    const pyBin = process.env.PYTHON_BIN || 'python3';
    const envDir = process.env.FORGEBOX_PY_ENV || DEFAULT_PY_ENV;

    const child = spawn(pyBin, ['-u', WORKER_SCRIPT], {
      cwd: process.cwd(),
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
        HOME: process.env.HOME || '/tmp',
        LANG: process.env.LANG || 'C.UTF-8',
        FORGEBOX_PY_ENV: envDir,
        PYTHONUNBUFFERED: '1',
      },
    });
    this.child = child;
    this._pid = child.pid ?? null;

    this.readyPromise = new Promise<void>((resolve, reject) => {
      let settled = false;
      const bootTimer = setTimeout(() => {
        if (!settled) {
          settled = true;
          this._state = 'error';
          reject(new Error('Python kernel startup timed out after 8000 ms'));
        }
      }, 8_000);

      const rl = readline.createInterface({ input: child.stdout });
      this.rl = rl;
      rl.on('line', (line) => {
        if (!line.startsWith(RPC_PREFIX)) {
          return;
        }
        const jsonStr = line.slice(RPC_PREFIX.length);
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(jsonStr) as Record<string, unknown>;
        } catch {
          return;
        }

        if (msg.event === 'ready') {
          this._pythonVersion = String(msg.pythonVersion || '');
          this._pipAvailable = Boolean(msg.pipAvailable);
          this._alive = true;
          this._state = 'idle';
          this.lastActivity = new Date().toISOString();
          if (!settled) {
            settled = true;
            clearTimeout(bootTimer);
            resolve();
          }
          return;
        }

        const id = typeof msg.id === 'string' ? msg.id : '';
        const pending = this.pending.get(id);
        if (pending) {
          clearTimeout(pending.timer);
          this.pending.delete(id);
          pending.resolve(msg);
        }
      });

      child.stderr.on('data', () => {
        // stderr from Python startup is not exposed directly unless via RPC
      });

      child.on('error', (err) => {
        this._alive = false;
        this._state = 'error';
        this.rejectAll(err);
        if (!settled) {
          settled = true;
          clearTimeout(bootTimer);
          reject(err);
        }
      });

      child.on('exit', () => {
        this._alive = false;
        this.child = null;
        this.readyPromise = null;
        if (this._state !== 'error') {
          this._state = 'disconnected';
        }
        this.rejectAll(new Error('Python kernel process exited.'));
        if (!settled) {
          settled = true;
          clearTimeout(bootTimer);
          reject(new Error('Python kernel exited before ready.'));
        }
      });
    });

    return this.readyPromise;
  }

  private rejectAll(err: Error) {
    for (const [id, req] of this.pending.entries()) {
      clearTimeout(req.timer);
      req.reject(err);
      this.pending.delete(id);
    }
  }

  async send(
    action: string,
    payload: Record<string, unknown> = {},
    timeoutMs = 30_000,
  ): Promise<Record<string, unknown>> {
    await this.ensureStarted();
    if (!this.child || !this._alive) {
      throw new Error('Python kernel is not running.');
    }

    this.reqCounter += 1;
    const id = `r-${this.reqCounter}-${Date.now().toString(36)}`;
    const prevState = this._state;
    if (action === 'execute' || action === 'install_packages') {
      this._state = 'busy';
    }
    this.lastActivity = new Date().toISOString();

    return new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        this.interrupt();
        if (action === 'execute' || action === 'install_packages') {
          this._state = 'idle';
        }
        reject(new Error(`Python kernel "${action}" timed out after ${timeoutMs} ms`));
      }, timeoutMs);

      this.pending.set(id, {
        resolve: (val) => {
          if (action === 'execute' || action === 'install_packages') {
            this._state = 'idle';
          } else {
            this._state = prevState === 'disconnected' ? 'idle' : prevState;
          }
          this.lastActivity = new Date().toISOString();
          resolve(val);
        },
        reject: (err) => {
          this._state = 'idle';
          reject(err);
        },
        timer,
      });

      this.child!.stdin.write(`${JSON.stringify({ id, action, ...payload })}\n`);
    });
  }

  interrupt(): void {
    if (this.child && this._alive) {
      try {
        this.child.kill('SIGINT');
      } catch {
        // ignore
      }
    }
  }

  async restart(): Promise<void> {
    await this.shutdown();
    await this.ensureStarted();
  }

  async shutdown(): Promise<void> {
    const c = this.child;
    const rl = this.rl;
    this._alive = false;
    this.readyPromise = null;
    this.child = null;
    this.rl = null;
    this._state = 'disconnected';
    this.rejectAll(new Error('Python kernel shutdown.'));
    if (rl) {
      try {
        rl.close();
      } catch {
        // ignore
      }
    }
    if (c) {
      try {
        if (!c.stdin.destroyed) {
          c.stdin.write(`${JSON.stringify({ id: 'shutdown', action: 'shutdown' })}\n`);
          c.stdin.end();
        }
      } catch {
        // ignore
      }
      await new Promise<void>((resolve) => {
        if (c.exitCode !== null || c.signalCode !== null) {
          resolve();
          return;
        }
        const forceTimer = setTimeout(() => {
          try {
            c.kill('SIGKILL');
          } catch {
            // ignore
          }
          resolve();
        }, 800);
        c.once('exit', () => {
          clearTimeout(forceTimer);
          resolve();
        });
        try {
          c.kill('SIGTERM');
        } catch {
          clearTimeout(forceTimer);
          resolve();
        }
      });
      try {
        c.stdout.destroy();
        c.stderr.destroy();
        c.unref();
      } catch {
        // ignore
      }
    }
  }
}

class PythonKernelManager {
  private sessions = new Map<string, ManagedPythonKernel>();
  // Scoped strictly server-side per userId: map<key, { value, updatedAt }>
  private userSecrets = new Map<string, Map<string, { value: string; updatedAt: string }>>();

  private getSessionKey(userId: string, notebookId: string): string {
    return `${userId}:${notebookId}`;
  }

  isLocalRuntimeAvailable(): boolean {
    return fs.existsSync(WORKER_SCRIPT);
  }

  getRuntimeInfo(): {
    available: boolean;
    workerScript: string;
    envDir: string;
    activeSessions: number;
    pipBootstrapped: boolean;
  } {
    const envDir = process.env.FORGEBOX_PY_ENV || DEFAULT_PY_ENV;
    return {
      available: this.isLocalRuntimeAvailable(),
      workerScript: WORKER_SCRIPT,
      envDir,
      activeSessions: Array.from(this.sessions.values()).filter((s) => s.alive).length,
      pipBootstrapped: fs.existsSync(path.join(envDir, 'pip_bootstrap', 'pip')),
    };
  }

  // ---------------------------------------------------------------------------
  // Secrets Manager (write-only from client; values NEVER returned or logged)
  // ---------------------------------------------------------------------------

  listSecrets(userId: string): NotebookSecretSummary[] {
    const map = this.userSecrets.get(userId);
    if (!map) return [];
    return Array.from(map.entries())
      .map(([key, entry]) => ({
        key,
        updatedAt: entry.updatedAt,
        masked: '••••••••',
      }))
      .sort((a, b) => a.key.localeCompare(b.key));
  }

  setSecret(userId: string, key: string, value: string): NotebookSecretSummary {
    const cleanKey = String(key || '').trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(cleanKey)) {
      throw new Error('Invalid secret key name. Use letters, digits, and underscores only.');
    }
    if (!value || typeof value !== 'string') {
      throw new Error('Secret value must be a non-empty string.');
    }
    let map = this.userSecrets.get(userId);
    if (!map) {
      map = new Map();
      this.userSecrets.set(userId, map);
    }
    const updatedAt = new Date().toISOString();
    map.set(cleanKey, { value, updatedAt });
    return { key: cleanKey, updatedAt, masked: '••••••••' };
  }

  deleteSecret(userId: string, key: string): boolean {
    const map = this.userSecrets.get(userId);
    if (!map) return false;
    return map.delete(key.trim());
  }

  private getSecretValuesForUser(userId: string): Record<string, string> {
    const out: Record<string, string> = {};
    const map = this.userSecrets.get(userId);
    if (map) {
      for (const [k, entry] of map.entries()) {
        out[k] = entry.value;
      }
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // Kernel Lifecycle
  // ---------------------------------------------------------------------------

  async startKernel(userId: string, notebookId: string): Promise<{
    sessionKey: string;
    state: 'idle' | 'busy' | 'starting' | 'disconnected' | 'error';
    pythonVersion: string;
    pipAvailable: boolean;
    pid: number | null;
  }> {
    const key = this.getSessionKey(userId, notebookId);
    let kernel = this.sessions.get(key);
    if (!kernel) {
      kernel = new ManagedPythonKernel(key);
      this.sessions.set(key, kernel);
    }
    await kernel.ensureStarted();
    await kernel.send('set_secrets', { secrets: this.getSecretValuesForUser(userId) }, 5_000);
    return {
      sessionKey: key,
      state: kernel.state,
      pythonVersion: kernel.pythonVersion,
      pipAvailable: kernel.pipAvailable,
      pid: kernel.pid,
    };
  }

  getKernelStatus(userId: string, notebookId: string) {
    const key = this.getSessionKey(userId, notebookId);
    const kernel = this.sessions.get(key);
    if (!kernel) {
      return {
        sessionKey: key,
        connected: false,
        state: 'disconnected' as const,
        pythonVersion: '',
        pipAvailable: fs.existsSync(path.join(process.env.FORGEBOX_PY_ENV || DEFAULT_PY_ENV, 'pip_bootstrap', 'pip')),
        pid: null as number | null,
      };
    }
    return {
      sessionKey: key,
      connected: kernel.alive,
      state: kernel.state,
      pythonVersion: kernel.pythonVersion,
      pipAvailable: kernel.pipAvailable,
      pid: kernel.pid,
    };
  }

  async execute(
    userId: string,
    notebookId: string,
    code: string,
    timeoutMs = 30_000,
  ): Promise<PythonKernelExecutionResult> {
    const key = this.getSessionKey(userId, notebookId);
    let kernel = this.sessions.get(key);
    if (!kernel) {
      kernel = new ManagedPythonKernel(key);
      this.sessions.set(key, kernel);
    }
    await kernel.ensureStarted();
    // Always sync latest authorized secrets before execution (never logged!)
    await kernel.send('set_secrets', { secrets: this.getSecretValuesForUser(userId) }, 5_000);

    const isPipCell = /^\s*(?:%|!)?pip3?\s+/im.test(code);
    const effectiveTimeout = isPipCell ? Math.max(timeoutMs, 120_000) : timeoutMs;
    const res = await kernel.send(
      'execute',
      { code, timeoutSec: Math.ceil(effectiveTimeout / 1000) },
      effectiveTimeout + 5_000,
    );
    const outputs = Array.isArray(res.outputs) ? (res.outputs as NotebookOutput[]) : [];
    const status = res.status === 'ok' ? 'ok' : 'error';
    const durationMs = typeof res.durationMs === 'number' ? res.durationMs : 1;
    return {
      status,
      outputs,
      durationMs,
      pythonVersion: kernel.pythonVersion,
    };
  }

  interruptKernel(userId: string, notebookId: string): boolean {
    const kernel = this.sessions.get(this.getSessionKey(userId, notebookId));
    if (!kernel || !kernel.alive) return false;
    kernel.interrupt();
    return true;
  }

  async restartKernel(userId: string, notebookId: string): Promise<{
    pythonVersion: string;
    pipAvailable: boolean;
    state: 'idle' | 'error' | 'disconnected';
  }> {
    const key = this.getSessionKey(userId, notebookId);
    let kernel = this.sessions.get(key);
    if (!kernel) {
      kernel = new ManagedPythonKernel(key);
      this.sessions.set(key, kernel);
    }
    await kernel.restart();
    await kernel.send('set_secrets', { secrets: this.getSecretValuesForUser(userId) }, 5_000);
    return {
      pythonVersion: kernel.pythonVersion,
      pipAvailable: kernel.pipAvailable,
      state: kernel.alive ? 'idle' : 'error',
    };
  }

  async shutdownKernel(userId: string, notebookId: string): Promise<void> {
    const key = this.getSessionKey(userId, notebookId);
    const kernel = this.sessions.get(key);
    if (kernel) {
      await kernel.shutdown();
      this.sessions.delete(key);
    }
  }

  // ---------------------------------------------------------------------------
  // Isolated Package Manager (confined to .forgebox_py_env/site-packages)
  // ---------------------------------------------------------------------------

  private async getUtilityKernel(): Promise<ManagedPythonKernel> {
    const key = '__system__:pkg-manager';
    let kernel = this.sessions.get(key);
    if (!kernel) {
      kernel = new ManagedPythonKernel(key);
      this.sessions.set(key, kernel);
    }
    await kernel.ensureStarted();
    return kernel;
  }

  async listPackages(): Promise<{ packages: PythonPackageInfo[]; pipAvailable: boolean; pythonVersion: string }> {
    const kernel = await this.getUtilityKernel();
    const res = await kernel.send('list_packages', {}, 15_000);
    return {
      packages: Array.isArray(res.packages) ? (res.packages as PythonPackageInfo[]) : [],
      pipAvailable: Boolean(res.pipAvailable),
      pythonVersion: kernel.pythonVersion,
    };
  }

  async installPackages(args: string[]): Promise<{
    status: 'ok' | 'error';
    outputs: NotebookOutput[];
    durationMs: number;
    packages: PythonPackageInfo[];
  }> {
    const kernel = await this.getUtilityKernel();
    const res = await kernel.send('install_packages', { args, timeoutSec: 120 }, 130_000);
    const list = await kernel.send('list_packages', {}, 15_000);
    const outputs = Array.isArray(res.outputs)
      ? (res.outputs as NotebookOutput[])
      : [
          {
            output_type: 'error',
            ename: 'PipInstallError',
            evalue: 'Unexpected response from package installer.',
            traceback: [],
          } as NotebookErrorOutput,
        ];
    return {
      status: res.status === 'ok' ? 'ok' : 'error',
      outputs,
      durationMs: typeof res.durationMs === 'number' ? res.durationMs : 0,
      packages: Array.isArray(list.packages) ? (list.packages as PythonPackageInfo[]) : [],
    };
  }

  async uninstallPackage(pkgName: string): Promise<{
    status: 'ok' | 'error';
    message: string;
    packages: PythonPackageInfo[];
  }> {
    const kernel = await this.getUtilityKernel();
    const res = await kernel.send('uninstall_package', { package: pkgName }, 30_000);
    const list = await kernel.send('list_packages', {}, 15_000);
    return {
      status: res.status === 'ok' ? 'ok' : 'error',
      message: String(res.message || ''),
      packages: Array.isArray(list.packages) ? (list.packages as PythonPackageInfo[]) : [],
    };
  }

  async shutdownAll(): Promise<void> {
    const entries = Array.from(this.sessions.entries());
    this.sessions.clear();
    await Promise.all(entries.map(([, kernel]) => kernel.shutdown().catch(() => {})));
  }
}

export const pythonKernelManager = new PythonKernelManager();
