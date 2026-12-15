// The serverless app never registers local shell endpoints.
export const desktopTerminalOrigin = () => false;
export function terminalGuard() {}
export function terminalRoutes() {}
export function terminalWs() { return []; }
export function closeTerminals() {}
export const useTerminal = () => null;
export const TerminalHost = ({ children }: { children: unknown }) => children;
