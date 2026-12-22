import { getDesktopCopy, DESKTOP_LANG_CODE } from "./copy";
import type { DesktopLocale } from "./uiTypes";

export const CoreStudioWebsiteLink = ({
  className,
  locale = DESKTOP_LANG_CODE,
}: {
  className?: string;
  locale?: DesktopLocale;
}) => (
  <a
    className={className}
    href={
      locale === "zh-CN"
        ? "https://getcorestudio.com/zh/"
        : "https://getcorestudio.com/"
    }
    target="_blank"
    rel="noopener noreferrer"
    onClick={(event) => {
      const host = window.corestudioHost;
      if (host?.openExternal) {
        event.preventDefault();
        void host.openExternal(event.currentTarget.href);
      }
    }}
  >
    {getDesktopCopy(locale).help.website}
  </a>
);
