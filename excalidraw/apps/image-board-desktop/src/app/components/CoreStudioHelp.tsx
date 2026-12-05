import {
  agentBridgeIcon,
  exportImageIcon,
  generateImageIcon,
  imageAssetsIcon,
} from "./CoreStudioIcons";
import "./CoreStudioHelp.css";
import type { DesktopLocale } from "../../shared/desktopLocale";
import { getDesktopCopy, DESKTOP_LANG_CODE } from "../copy";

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
      const link = event.currentTarget;
      const bridge = link.ownerDocument.defaultView?.imageBoardDesktop;
      if (bridge?.openExternal) {
        event.preventDefault();
        void bridge.openExternal(link.href);
      }
    }}
  >
    {getDesktopCopy(locale).help.website}
  </a>
);

export const CoreStudioHelpHeader = ({ locale }: { locale: DesktopLocale }) => {
  const { help } = getDesktopCopy(locale);
  const topics = [
    [help.assetsTitle, help.assets, imageAssetsIcon],
    [help.presentTitle, help.present, exportImageIcon],
    [help.generateTitle, help.generate, generateImageIcon],
    [help.agentsTitle, help.agents, agentBridgeIcon],
  ] as const;

  return (
    <div className="corestudio-help">
      <div className="corestudio-help__intro">
        <p>{help.about}</p>
        <CoreStudioWebsiteLink
          className="corestudio-help__website"
          locale={locale}
        />
      </div>
      <dl className="corestudio-help__topics">
        {topics.map(([title, description, icon]) => (
          <div key={title}>
            <dt>
              {icon}
              {title}
            </dt>
            <dd>{description}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
};
