// Minimal, zero-dependency RFC 6455 WebSocket server over a Node http.Server.
// Used for Etude's multiplexed realtime channel (/api/ws) so desktop and browser clients
// never exhaust Chromium's 6-connection-per-origin HTTP/1.1 pool with SSE / long-polls.
import { createHash } from "node:crypto";
import { isUtf8 } from "node:buffer";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_INCOMING_BYTES = 256 * 1024;
const MAX_BACKPRESSURE_BYTES = 16 * 1024 * 1024;
const HEARTBEAT_MS = 25_000;
const GRACEFUL_CLOSE_DESTROY_MS = 500;

export interface WsUpgradeRequest {
  req: IncomingMessage;
  url: URL;
}

export interface WsConnection {
  send(text: string): boolean;
  close(code?: number, reason?: string): void;
  readonly closed: boolean;
  onMessage(fn: (text: string) => void): void;
  onClose(fn: () => void): void;
}

export interface WsServerOptions {
  /** Pathname handled by this WebSocket server (e.g. "/api/ws"). */
  path: string;
  /** Return null to accept the upgrade, or `{ status, message }` to refuse it before switching protocols. */
  authorize?: (info: WsUpgradeRequest) => { status: number; message: string } | null;
  onConnection: (conn: WsConnection, info: WsUpgradeRequest) => void;
}

function rejectUpgrade(socket: Duplex, status: number, message: string) {
  const reason =
    status === 400
      ? "Bad Request"
      : status === 401
        ? "Unauthorized"
        : status === 403
          ? "Forbidden"
          : status === 404
            ? "Not Found"
            : status === 421
              ? "Misdirected Request"
              : "Error";
  const body = JSON.stringify({ error: message });
  socket.once("error", () => socket.destroy());
  try {
    socket.end(
      `HTTP/1.1 ${status} ${reason}\r\n` +
        "Content-Type: application/json\r\n" +
        `Content-Length: ${Buffer.byteLength(body)}\r\n` +
        "Connection: close\r\n\r\n" +
        body,
    );
  } catch {
    socket.destroy();
  }
}

function encodeFrame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  let header: Buffer;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function encodeClosePayload(code: number, reason = ""): Buffer {
  const text = reason ? Buffer.from(reason, "utf8").subarray(0, 123) : Buffer.alloc(0);
  const out = Buffer.allocUnsafe(2 + text.length);
  out.writeUInt16BE(code, 0);
  if (text.length) text.copy(out, 2);
  return out;
}

class SocketWsConnection implements WsConnection {
  private readonly socket: Duplex;
  private messageHandlers: ((text: string) => void)[] = [];
  private closeHandlers: (() => void)[] = [];
  private buf: Buffer<ArrayBufferLike> = Buffer.alloc(0);
  private fragOpcode: number | null = null;
  private fragChunks: Buffer[] = [];
  private fragBytes = 0;
  private isClosed = false;
  private alive = true;
  private pingTimer: ReturnType<typeof setInterval>;

  constructor(socket: Duplex) {
    this.socket = socket;
    const raw = socket as Duplex & { setNoDelay?: (noDelay?: boolean) => void; setKeepAlive?: (enable?: boolean) => void };
    raw.setNoDelay?.(true);
    raw.setKeepAlive?.(true);

    socket.on("data", (chunk: Buffer) => this.onData(chunk));
    socket.on("error", () => this.teardown(true));
    socket.on("end", () => this.teardown(true));
    socket.on("close", () => this.teardown(true));

    this.pingTimer = setInterval(() => {
      if (this.isClosed) return;
      if (!this.alive) {
        this.teardown(true);
        return;
      }
      this.alive = false;
      this.writeFrame(0x9, Buffer.alloc(0));
    }, HEARTBEAT_MS);
    this.pingTimer.unref?.();
  }

  /** Processes any pipelined bytes that arrived with the HTTP upgrade `head` after handlers are wired. */
  start(head: Buffer) {
    if (!this.isClosed && head.length) this.onData(head);
  }

  get closed(): boolean {
    return this.isClosed;
  }

  onMessage(fn: (text: string) => void) {
    if (!this.isClosed) this.messageHandlers.push(fn);
  }

  onClose(fn: () => void) {
    if (this.isClosed) {
      try {
        fn();
      } catch {}
      return;
    }
    this.closeHandlers.push(fn);
  }

  send(text: string): boolean {
    if (this.isClosed || this.socket.destroyed || !this.socket.writable) return false;
    if (this.socket.writableLength > MAX_BACKPRESSURE_BYTES) {
      this.close(1008, "slow consumer");
      return false;
    }
    return this.writeFrame(0x1, Buffer.from(text, "utf8"));
  }

  close(code = 1000, reason = "") {
    if (this.isClosed) return;
    const immediateDestroy = code === 1008;
    const frame = encodeFrame(0x8, encodeClosePayload(code, reason));
    if (immediateDestroy) {
      try {
        if (!this.socket.destroyed && this.socket.writable) this.socket.write(frame);
      } catch {}
      this.teardown(true);
      return;
    }
    // Graceful close: flush queued frames + Close frame with socket.end(), then enforce a short destroy fallback.
    this.teardown(false);
    try {
      if (!this.socket.destroyed) {
        if (this.socket.writable) this.socket.end(frame);
        else this.socket.end();
        const killer = setTimeout(() => {
          try {
            if (!this.socket.destroyed) this.socket.destroy();
          } catch {}
        }, GRACEFUL_CLOSE_DESTROY_MS);
        killer.unref?.();
        this.socket.once("close", () => clearTimeout(killer));
      }
    } catch {
      try {
        this.socket.destroy();
      } catch {}
    }
  }

  private writeFrame(opcode: number, payload: Buffer): boolean {
    if (this.isClosed || this.socket.destroyed || !this.socket.writable) return false;
    try {
      this.socket.write(encodeFrame(opcode, payload));
      return true;
    } catch {
      this.teardown(true);
      return false;
    }
  }

  private teardown(destroySocket: boolean) {
    if (this.isClosed) {
      if (destroySocket) {
        try {
          if (!this.socket.destroyed) this.socket.destroy();
        } catch {}
      }
      return;
    }
    this.isClosed = true;
    clearInterval(this.pingTimer);
    this.buf = Buffer.alloc(0);
    this.fragChunks = [];
    this.fragBytes = 0;
    if (destroySocket) {
      try {
        if (!this.socket.destroyed) this.socket.destroy();
      } catch {}
    }
    const handlers = this.closeHandlers;
    this.closeHandlers = [];
    this.messageHandlers = [];
    for (const fn of handlers) {
      try {
        fn();
      } catch {}
    }
  }

  private onData(chunk: Buffer) {
    if (this.isClosed || !chunk.length) return;
    this.alive = true;
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;

    let offset = 0;
    while (this.buf.length - offset >= 2) {
      const b0 = this.buf[offset];
      const b1 = this.buf[offset + 1];
      const fin = (b0 & 0x80) !== 0;
      const rsv = b0 & 0x70;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;

      if (rsv !== 0 || !masked) {
        this.close(1002, "protocol error");
        return;
      }

      let payloadLen = b1 & 0x7f;
      let headerLen = 2;
      if (payloadLen === 126) {
        if (this.buf.length - offset < 4) break;
        payloadLen = this.buf.readUInt16BE(offset + 2);
        headerLen = 4;
      } else if (payloadLen === 127) {
        if (this.buf.length - offset < 10) break;
        const big = this.buf.readBigUInt64BE(offset + 2);
        if (big > BigInt(MAX_INCOMING_BYTES)) {
          this.close(1009, "message too large");
          return;
        }
        payloadLen = Number(big);
        headerLen = 10;
      }

      if (payloadLen > MAX_INCOMING_BYTES) {
        this.close(1009, "message too large");
        return;
      }

      const frameLen = headerLen + 4 + payloadLen;
      if (this.buf.length - offset < frameLen) break;

      const maskStart = offset + headerLen;
      const payloadStart = maskStart + 4;
      const payload = Buffer.allocUnsafe(payloadLen);
      for (let i = 0; i < payloadLen; i++) {
        payload[i] = this.buf[payloadStart + i] ^ this.buf[maskStart + (i & 3)];
      }
      offset += frameLen;

      if (opcode >= 0x8) {
        // Control frames cannot be fragmented and must be <= 125 bytes.
        if (!fin || payloadLen > 125) {
          this.close(1002, "invalid control frame");
          return;
        }
        if (opcode === 0x8) {
          this.close(1000);
          return;
        }
        if (opcode === 0x9) {
          this.writeFrame(0xA, payload);
          continue;
        }
        if (opcode === 0xA) {
          this.alive = true;
          continue;
        }
        this.close(1002, "unknown control opcode");
        return;
      }

      if (opcode === 0x0) {
        if (this.fragOpcode === null) {
          this.close(1002, "unexpected continuation");
          return;
        }
        this.fragBytes += payload.length;
        if (this.fragBytes > MAX_INCOMING_BYTES) {
          this.close(1009, "message too large");
          return;
        }
        if (payload.length) this.fragChunks.push(payload);
        if (fin) {
          const op = this.fragOpcode;
          const full = Buffer.concat(this.fragChunks);
          this.fragOpcode = null;
          this.fragChunks = [];
          this.fragBytes = 0;
          if (op === 0x1) this.dispatchText(full);
        }
        continue;
      }

      if (opcode !== 0x1 && opcode !== 0x2) {
        this.close(1002, "unsupported opcode");
        return;
      }
      if (this.fragOpcode !== null) {
        this.close(1002, "interleaved data frame");
        return;
      }
      if (!fin) {
        this.fragOpcode = opcode;
        this.fragChunks = [payload];
        this.fragBytes = payload.length;
        continue;
      }
      if (opcode === 0x1) this.dispatchText(payload);
    }

    if (offset > 0 && !this.isClosed) {
      this.buf = offset >= this.buf.length ? Buffer.alloc(0) : this.buf.subarray(offset);
    }
  }

  private dispatchText(payload: Buffer) {
    if (!isUtf8(payload)) return this.close(1007, "invalid text");
    const text = payload.toString("utf8");
    for (const fn of [...this.messageHandlers]) {
      if (this.isClosed) break;
      try {
        fn(text);
      } catch {}
    }
  }
}

export interface UpgradeEmitter {
  once?(event: "close", listener: () => void): unknown;
  on(event: "upgrade", listener: (req: IncomingMessage, socket: Duplex, head: Buffer) => void): unknown;
  off?(event: "upgrade", listener: (req: IncomingMessage, socket: Duplex, head: Buffer) => void): unknown;
  removeListener?(event: "upgrade", listener: (req: IncomingMessage, socket: Duplex, head: Buffer) => void): unknown;
}

/** Attaches an RFC 6455 WebSocket handler to a Node http.Server. Returns a cleanup function. */
export function attachWsServer(server: UpgradeEmitter, ...routes: WsServerOptions[]): () => void {
  const active = new Set<WsConnection>();

  const onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    let url: URL;
    try {
      url = new URL(req.url ?? "/", `http://${req.headers.host || "localhost"}`);
    } catch {
      return rejectUpgrade(socket, 400, "bad request url");
    }
    const opts = routes.find((route) => url.pathname === route.path);
    if (!opts) {
      return rejectUpgrade(socket, 404, "not found");
    }
    if (req.method !== "GET") {
      return rejectUpgrade(socket, 400, "expected GET");
    }
    const upgrade = String(req.headers.upgrade ?? "").toLowerCase();
    const version = String(req.headers["sec-websocket-version"] ?? "");
    const key = String(req.headers["sec-websocket-key"] ?? "").trim();
    if (upgrade !== "websocket" || version !== "13" || !/^[A-Za-z0-9+/]{22}==$/.test(key)) {
      return rejectUpgrade(socket, 400, "invalid websocket upgrade");
    }

    const denied = opts.authorize?.({ req, url });
    if (denied) {
      return rejectUpgrade(socket, denied.status, denied.message);
    }

    const accept = createHash("sha1").update(key + WS_GUID).digest("base64");
    try {
      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\n" +
          "Upgrade: websocket\r\n" +
          "Connection: Upgrade\r\n" +
          `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
      );
    } catch {
      socket.destroy();
      return;
    }

    const conn = new SocketWsConnection(socket);
    active.add(conn);
    conn.onClose(() => active.delete(conn));
    opts.onConnection(conn, { req, url });
    // Process pipelined `head` bytes AFTER onConnection has registered its message & close listeners.
    conn.start(head);
  };

  server.on("upgrade", onUpgrade);

  return () => {
    if (server.off) server.off("upgrade", onUpgrade);
    else server.removeListener?.("upgrade", onUpgrade);
    for (const c of [...active]) c.close(1001, "server closing");
    active.clear();
  };
}
