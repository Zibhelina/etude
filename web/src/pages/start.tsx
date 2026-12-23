// Home route (`/start`) dispatcher. Desktop/Web renders <DesktopHome />;
// phone renders the native-feel <PhoneHome /> with the Split Floating Liquid Glass Dock.
import { usePhone } from "@/lib/phone";
import { DesktopHome } from "@/components/desktop-home";
// Phone-only and lazy (warmed on phones) so the desktop/web boot graph stays small.
import { LazyPhoneHome as PhoneHome } from "@/lib/lazy-pages";
import { useLocation } from "@/lib/router";

// The shell can keep this route mounted during a detour. Pane-local Homes
// use their own LocationContext rather than the window's current URL.
export function StartPage({ onEntry }: { onEntry?(entry: boolean): void }) {
  const phone = usePhone();
  const { path } = useLocation();
  if (phone) return <PhoneHome />;
  return <DesktopHome active={path === "/start"} onEntry={onEntry} />;
}
