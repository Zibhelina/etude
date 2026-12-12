export function parsePluginScreenRoute(pathname: string): { pluginId: string; screenId: string } | null {
  if (!pathname.startsWith("/plugin/")) return null;
  const parts = pathname.slice("/plugin/".length).split("/");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  try {
    return {
      pluginId: decodeURIComponent(parts[0]),
      screenId: decodeURIComponent(parts[1]),
    };
  } catch {
    return null;
  }
}
