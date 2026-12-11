// Home route (`/start`) dispatcher. Public Desktop/Web renders <DesktopHome />;
// private mobile (`frontier/main`) swaps in <PhoneHome /> when `phone` is true.
import { usePhone } from "@/lib/phone";
import { DesktopHome } from "@/components/desktop-home";

export function StartPage() {
  const phone = usePhone();
  if (phone) return <DesktopHome />;
  return <DesktopHome />;
}
