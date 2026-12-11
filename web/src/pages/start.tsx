// Home route (`/start`) dispatcher. Desktop/Web renders <DesktopHome />;
// mobile builds swap in <PhoneHome /> when `phone` is true.
import { usePhone } from "@/lib/phone";
import { DesktopHome } from "@/components/desktop-home";

export function StartPage() {
  const phone = usePhone();
  if (phone) return <DesktopHome />;
  return <DesktopHome />;
}
