import { useLocation } from "react-router-dom";
import { Toaster } from "sonner";
import { useResponsive } from "../../hooks/useResponsive";

/** Messages at the top right. On the POS they hide neither its bar, the bill
 *  nor the main button: bottom left on a till, below the bar on a phone. */
const AppToaster = () => {
  const onPos = useLocation().pathname.startsWith("/pos");
  const { isMobile } = useResponsive();
  return (
    <Toaster
      richColors
      position={onPos && !isMobile ? "bottom-left" : "top-right"}
      mobileOffset={onPos ? { top: 64 } : undefined}
    />
  );
};

export default AppToaster;
