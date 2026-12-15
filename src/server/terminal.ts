import { spawn, type ChildProcess } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, isAbsolute, join } from "node:path";
import { Writable } from "node:stream";
import type { Etude } from "../core/engine.ts";
import { defaultDriver } from "../core/sql.ts";
import { EtudeError } from "../core/errors.ts";
import type { WsConnection } from "./ws.ts";

const MAX_SESSIONS = 12;
const HISTORY_BYTES = 128 * 1024;
const windows = process.platform === "win32";

function executable(path: string | undefined): path is string {
  if (!path || !isAbsolute(path)) return false;
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

const system = join(process.env.SystemRoot || "C:\\Windows", "System32");
const python = windows ? undefined : (process.env.PATH ?? "/usr/bin:/bin").split(delimiter)
  .filter(isAbsolute).map((dir) => join(dir, "python3")).find(executable);
const shell = windows
  ? [join(system, "WindowsPowerShell", "v1.0", "powershell.exe"), join(system, "cmd.exe")].find(executable)
  : [process.env.SHELL, "/bin/bash", "/bin/sh"].find(executable);

export function terminalAvailable(e: Etude, localOnly?: boolean) {
  return localOnly !== false && defaultDriver() === "node" && !e.db.sql.attachImage && !!shell && (windows || !!python);
}

export function terminalInfo() {
  return { available: !!shell, platform: process.platform, shell };
}

function validSize(cols: unknown, rows: unknown) {
  return typeof cols === "number" && Number.isInteger(cols) && cols >= 10 && cols <= 500 &&
    typeof rows === "number" && Number.isInteger(rows) && rows >= 4 && rows <= 200 ? { cols, rows } : null;
}

function directory(cwd: unknown): string {
  if (typeof cwd === "string" && cwd.length <= 4096 && isAbsolute(cwd) && !cwd.includes("\0")) {
    try {
      if (statSync(cwd).isDirectory()) {
        accessSync(cwd, constants.X_OK);
        return cwd;
      }
    } catch {
      throw new EtudeError("Invalid working directory");
    }
  }
  throw new EtudeError("Invalid working directory");
}

// Keep raw bytes in a fixed-size ring. Discard a partial leading code point on replay.
export class TerminalHistory {
  private bytes = Buffer.alloc(HISTORY_BYTES);
  private end = 0;
  private size = 0;

  append(text: string) {
    const bytes = Buffer.from(text);
    const start = Math.max(0, bytes.length - HISTORY_BYTES);
    const n = bytes.copy(this.bytes, this.end, start);
    bytes.copy(this.bytes, 0, start + n);
    this.end = (this.end + bytes.length - start) % HISTORY_BYTES;
    this.size = Math.min(HISTORY_BYTES, this.size + bytes.length);
  }

  replay() {
    const data = this.size < HISTORY_BYTES ? this.bytes.subarray(0, this.size)
      : Buffer.concat([this.bytes.subarray(this.end), this.bytes.subarray(0, this.end)]);
    let offset = 0;
    while ((data[offset] & 0xc0) === 0x80) offset++;
    return data.toString("utf8", offset);
  }
}

export interface TerminalSession {
  id: string;
  title: string;
  cwd: string;
  shell: string;
  cols: number;
  rows: number;
  alive: boolean;
  created: number;
  code?: number;
}

class Session {
  readonly info: TerminalSession;
  readonly ready: Promise<void>;
  readonly closed: Promise<void>;
  private child: ChildProcess;
  private history = new TerminalHistory();
  private clients = new Set<WsConnection>();
  private control?: Writable;
  private stopping = false;

  constructor(info: TerminalSession) {
    this.info = info;
    const env: NodeJS.ProcessEnv = { ...process.env, TERM: "xterm-256color", COLORTERM: "truecolor", LANG: process.env.LANG || "en_US.UTF-8" };
    delete env.ETUDE_TOKEN;
    delete env.ELECTRON_RUN_AS_NODE;
    const { shell, cwd, cols, rows } = info;
    const child = this.child = windows
      ? spawn(shell, shell.endsWith("cmd.exe") ? ["/Q"] : ["-NoLogo", "-NoExit", "-Command", "-"], { cwd, env, windowsHide: true })
      : spawn(python!, ["-I", join(import.meta.dirname, "terminal-pty.py"), shell, String(cols), String(rows)],
        { cwd, env, stdio: ["pipe", "pipe", "pipe", "pipe"] });
    const control = child.stdio[3];
    if (control instanceof Writable) this.control = control;
    this.ready = new Promise((resolve, reject) => {
      const failed = () => reject(new EtudeError("Terminal unavailable", 503));
      child.once("error", failed);
      child.once("close", failed);
      // On Unix wait until the shell owns the controlling TTY, not just the Python process.
      if (this.control) this.control.once("data", () => resolve());
      else child.once("spawn", () => resolve());
    });
    this.closed = new Promise((resolve) => {
      child.once("close", (code) => {
        info.alive = false;
        info.code = code ?? 1;
        this.broadcast({ type: "exit", code: info.code });
        for (const client of this.clients) client.close();
        resolve();
      });
    });
    for (const stream of [child.stdin, this.control]) stream?.on("error", () => void this.stop());
    const output = (data: string) => {
      this.history.append(data);
      this.broadcast({ type: "data", data });
    };
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding("utf8").on("data", output);
      stream.on("error", () => void this.stop());
    }
  }

  private broadcast(message: object) {
    if (!this.clients.size) return;
    const text = JSON.stringify(message);
    for (const client of this.clients) client.send(text);
  }

  attach(client: WsConnection) {
    client.send(JSON.stringify({ type: "replay", data: this.history.replay() }));
    if (!this.info.alive) {
      client.send(JSON.stringify({ type: "exit", code: this.info.code }));
      return client.close();
    }
    this.clients.add(client);
    client.onClose(() => this.clients.delete(client));
    client.onMessage((text) => {
      let msg: { type?: unknown; data?: unknown; cols?: unknown; rows?: unknown } | null;
      try {
        msg = JSON.parse(text);
      } catch {
        return client.close(1007);
      }
      if (this.stopping || !this.info.alive) return;
      const input = this.child.stdin;
      if (msg?.type === "input" && typeof msg.data === "string" && input?.writable) {
        if (input.writableLength > 256 * 1024) return client.close(1009);
        input.write(windows ? msg.data.replace(/\r(?!\n)/g, "\r\n") : msg.data);
      } else if (msg?.type === "resize") {
        const size = validSize(msg.cols, msg.rows);
        if (!size) return client.close(1008);
        if (this.control && this.control.writableLength > 4096) return client.close(1009);
        Object.assign(this.info, size);
        const frame = Buffer.alloc(4);
        frame.writeUInt16BE(size.cols);
        frame.writeUInt16BE(size.rows, 2);
        this.control?.write(frame);
      } else client.close(1008);
    });
  }

  stop() {
    if (this.stopping || !this.info.alive) return this.closed;
    this.stopping = true;
    // EOF also reaches the supervisor when Node exits without running its close hooks.
    this.control?.end();
    this.child.stdin?.end();
    if (windows && this.child.pid) {
      const killer = spawn(join(system, "taskkill.exe"), ["/pid", String(this.child.pid), "/t", "/f"], { windowsHide: true });
      killer.on("error", () => this.child.kill());
    }
    const force = setTimeout(() => this.child.kill("SIGTERM"), 1000);
    // The Unix helper owns escalation and reaping. Killing it would orphan its jobs.
    const kill = windows ? setTimeout(() => this.child.kill("SIGKILL"), 2000) : undefined;
    void this.closed.then(() => { clearTimeout(force); clearTimeout(kill); });
    return this.closed;
  }
}

class Sessions {
  private sessions = new Map<string, Session>();
  private closed = false;

  list() {
    return Array.from(this.sessions.values(), (s) => s.info);
  }

  get(id: string) {
    return this.sessions.get(id);
  }

  prepare({ cols = 80, rows = 24, cwd = homedir(), title }: Record<string, unknown>) {
    if (!shell || this.closed) throw new EtudeError("Terminal unavailable", 503);
    const size = validSize(cols, rows);
    if (!size) throw new EtudeError("Invalid terminal size");
    if (title !== undefined && (typeof title !== "string" || !title.trim() || title.length > 128 || /\p{Cc}/u.test(title)))
      throw new EtudeError("Invalid terminal title");
    return { ...size, cwd: directory(cwd), shell, title: title ?? basename(shell) };
  }

  async create(options: Omit<TerminalSession, "id" | "alive" | "created" | "code">) {
    if (this.closed) throw new EtudeError("Terminal unavailable", 503);
    const info = { ...options, id: crypto.randomUUID(), alive: true, created: Date.now() };
    if (this.sessions.size >= MAX_SESSIONS) {
      const exited = this.list().find((s) => !s.alive);
      if (!exited) throw new EtudeError("Terminal session limit reached", 429);
      this.sessions.delete(exited.id);
    }
    const session = new Session(info);
    this.sessions.set(info.id, session);
    try {
      await session.ready;
      return info;
    } catch (err) {
      await session.stop();
      this.sessions.delete(info.id);
      throw err;
    }
  }

  async remove(id: string) {
    const session = this.sessions.get(id);
    if (!session) throw new EtudeError("Terminal not found", 404);
    await session.stop();
    this.sessions.delete(id);
  }

  close() {
    this.closed = true;
    for (const session of this.sessions.values()) void session.stop();
    this.sessions.clear();
  }
}

const pools = new WeakMap<Etude, Sessions>();

export function closeTerminals(e: Etude) {
  pools.get(e)?.close();
}

export function terminals(e: Etude) {
  const existing = pools.get(e);
  if (existing) return existing;
  const pool = new Sessions();
  pools.set(e, pool);
  e.onClose(() => pool.close());
  return pool;
}
