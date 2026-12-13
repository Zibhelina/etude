import { getQuickJS, shouldInterruptAfterDeadline } from "quickjs-emscripten";

// The code grader evaluates the visitor's answer. Only JSON may cross the VM boundary.
export async function gradeCode(grader: string, args: Record<string, unknown>) {
  const vm = await getQuickJS();
  const source = `JSON.stringify((function ({answer, view, key, fields}) {
    ${grader}
  })(JSON.parse(${JSON.stringify(JSON.stringify(args))})));`;
  const result = vm.evalCode(source, {
    memoryLimitBytes: 64 * 1024 * 1024,
    maxStackSizeBytes: 256 * 1024,
    shouldInterrupt: shouldInterruptAfterDeadline(Date.now() + 500),
  });
  return JSON.parse(String(result));
}
