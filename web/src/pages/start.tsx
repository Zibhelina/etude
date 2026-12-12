import { DesktopHome } from "@/components/desktop-home";
import { useLocation } from "@/lib/router";

// The shell can keep this route mounted during a detour. Pane-local Homes
// use their own LocationContext rather than the window's current URL.
export function StartPage({ onEntry }: { onEntry?(entry: boolean): void }) {
  const { path } = useLocation();
  return <DesktopHome active={path === "/start"} onEntry={onEntry} />;
}
