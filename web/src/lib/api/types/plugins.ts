export interface PluginScreenInfo {
  id: string;
  title: string;
  view: string;
  replaceHome?: boolean;
}

export interface PluginManifestInfo {
  etude: "plugin/1";
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  main: string;
  views?: Record<string, string>;
  styles?: string[];
  layout?: import("../../../../../src/core/plugin-layout.ts").PluginLayoutConfig;
  screens?: PluginScreenInfo[];
  permissions: string[];
  platforms: ("desktop" | "web")[];
}

export interface InstalledPluginInfo {
  id: string;
  manifest: PluginManifestInfo;
  hash: string;
  enabled: boolean;
  granted: string[];
  pendingPermissions: string[];
  source: "local" | "market" | "bundled";
  installedAt: string;
  updatedAt: string;
  bytes: number;
  fileCount: number;
  permissionLabels?: Record<string, string>;
}

export interface BundledPluginInfo {
  id: string;
  manifest: PluginManifestInfo;
  hash: string;
  installed: boolean;
  permissionLabels?: Record<string, string>;
}
