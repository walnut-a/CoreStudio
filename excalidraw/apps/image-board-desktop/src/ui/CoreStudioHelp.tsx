import {
  agentBridgeIcon,
  exportImageIcon,
  generateImageIcon,
  imageAssetsIcon,
} from "./CoreStudioIcons";
import "./CoreStudioHelp.css";
import { copy, DESKTOP_LANG_CODE } from "./copy";

export const CoreStudioWebsiteLink = ({
  className,
}: {
  className?: string;
}) => (
  <a
    className={className}
    href={
      DESKTOP_LANG_CODE === "zh-CN"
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
    {copy.help.website}
  </a>
);

export const CoreStudioHelpHeader = () => {
  const { help } = copy;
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
