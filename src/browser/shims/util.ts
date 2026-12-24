// node:util in the browser build: the CLI parses its arguments with parseArgs, and the in-app
// assistant (Ask Etude) runs CLI commands in the worker. @pkgjs/parseargs is Node's own
// implementation, published for other runtimes.
import { parseArgs } from "@pkgjs/parseargs";

// Callback-style functions wrapped at module load (e.g. promisify(execFile)) must not throw until called.
export function promisify<A extends unknown[], T>(fn: (...args: [...A, (err: unknown, value: T) => void]) => unknown): (...args: A) => Promise<T> {
  return (...args) =>
    new Promise<T>((resolve, reject) => {
      fn(...args, (err: unknown, value: T) => (err ? reject(err) : resolve(value)));
    });
}

export { parseArgs };
export default { parseArgs, promisify };
