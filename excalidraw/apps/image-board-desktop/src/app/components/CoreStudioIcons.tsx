import type { ReactNode } from "react";

export const CORE_STUDIO_ICON_STROKE_WIDTH = 1.6;

interface LineIconProps {
  children: ReactNode;
  className?: string;
  size?: number;
}

export const LineIcon = ({ children, className, size = 24 }: LineIconProps) => (
  <svg
    aria-hidden="true"
    focusable="false"
    className={className}
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={CORE_STUDIO_ICON_STROKE_WIDTH}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {children}
  </svg>
);

export const imageAssetsIcon = (
  <LineIcon>
    <rect x="6" y="4" width="15" height="13" rx="2.5" />
    <path d="m7 14 4-4 3.5 3.5 2-2 4 4M3 8v10a2 2 0 0 0 2 2h12" />
    <circle cx="16.5" cy="8" r="1" fill="currentColor" stroke="none" />
  </LineIcon>
);

export const leftSidebarIcon = (
  <LineIcon>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2.25" />
    <path d="M9 4.5v15" />
    <rect
      x="4.5"
      y="5.5"
      width="3.75"
      height="13"
      rx="1"
      fill="currentColor"
      opacity="0.2"
      stroke="none"
    />
  </LineIcon>
);

export const rightDockIcon = (
  <LineIcon>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2.25" />
    <path d="M15 4.5v15" />
    <rect
      x="15.75"
      y="5.5"
      width="3.75"
      height="13"
      rx="1"
      fill="currentColor"
      opacity="0.2"
      stroke="none"
    />
  </LineIcon>
);

export const plusIcon = (
  <LineIcon>
    <path d="M12 5v14M5 12h14" />
  </LineIcon>
);

export const projectBoardIcon = (className?: string) => (
  <LineIcon className={className}>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
    <path d="M7.5 8.5h4.25v7H7.5zM15 8.5h2M15 11.75h2" />
  </LineIcon>
);

export const menuIcon = (
  <LineIcon size={20}>
    <path d="M4.5 7h15M4.5 12h15M4.5 17h15" />
  </LineIcon>
);

export const closeIcon = (
  <LineIcon size={18}>
    <path d="M7.5 7.5 16.5 16.5" />
    <path d="M16.5 7.5 7.5 16.5" />
  </LineIcon>
);

export const homeIcon = (
  <LineIcon size={20}>
    <path d="M4.5 10.5 12 4.5l7.5 6" />
    <path d="M6.5 9v10a1.25 1.25 0 0 0 1.25 1.25h8.5A1.25 1.25 0 0 0 17.5 19V9" />
    <path d="M10 20.25v-5.75a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v5.75" />
  </LineIcon>
);

export const generateImageIcon = (
  <LineIcon>
    <path d="M6.25 18.25h11.5a1.5 1.5 0 0 0 1.5-1.5v-7.5a1.5 1.5 0 0 0-1.5-1.5H6.25a1.5 1.5 0 0 0-1.5 1.5v7.5a1.5 1.5 0 0 0 1.5 1.5Z" />
    <path d="m7.75 15.75 3-3 2.25 2.25 1.25-1.25 2 2" />
    <path d="M14.75 4.75 16 7.25l2.5 1.25L16 9.75l-1.25 2.5-1.25-2.5L11 8.5l2.5-1.25 1.25-2.5Z" />
  </LineIcon>
);

export const agentBridgeIcon = (
  <LineIcon>
    <path d="M8.25 4.75v5" />
    <path d="M15.75 4.75v5" />
    <path d="M6.25 9.75h11.5v2.5a5.75 5.75 0 0 1-11.5 0v-2.5Z" />
    <path d="M12 18v1.25" />
  </LineIcon>
);

export const projectFolderIcon = (
  <LineIcon>
    <path d="M3.75 7a1.75 1.75 0 0 1 1.75-1.75h4.1l1.65 2h7.25a1.75 1.75 0 0 1 1.75 1.75v8.25a1.75 1.75 0 0 1-1.75 1.75H5.5a1.75 1.75 0 0 1-1.75-1.75V7Z" />
    <path d="M3.75 9.75h16.5" />
  </LineIcon>
);

export const recentProjectIcon = (
  <LineIcon>
    <path d="M19.25 12a7.25 7.25 0 1 1-2.12-5.13" />
    <path d="M19.25 5.75v4h-4" />
    <path d="M12 8.25v4l2.5 1.5" />
  </LineIcon>
);

export const revealProjectIcon = (
  <LineIcon>
    <path d="M4.75 8.25a1.5 1.5 0 0 1 1.5-1.5h3.75l1.35 1.75h6.4a1.5 1.5 0 0 1 1.5 1.5v1.25" />
    <path d="M5.25 17.75 7 10.75h12l-1.75 7H5.25Z" />
  </LineIcon>
);

export const trashProjectIcon = (
  <LineIcon size={18}>
    <path d="M8.25 8.25v8" />
    <path d="M12 8.25v8" />
    <path d="M15.75 8.25v8" />
    <path d="M5.75 6.25h12.5" />
    <path d="M9.25 6.25V4.75h5.5v1.5" />
    <path d="m6.75 6.25.75 12a1.5 1.5 0 0 0 1.5 1.4h6a1.5 1.5 0 0 0 1.5-1.4l.75-12" />
  </LineIcon>
);

export const copyIcon = (
  <LineIcon>
    <rect x="8.25" y="8.25" width="10.5" height="10.5" rx="1.75" />
    <path d="M15.75 8.25v-1.5A1.5 1.5 0 0 0 14.25 5.25h-7.5a1.5 1.5 0 0 0-1.5 1.5v7.5a1.5 1.5 0 0 0 1.5 1.5h1.5" />
  </LineIcon>
);

export const exportImageIcon = (
  <LineIcon>
    <path d="M12 4.75v9.5" />
    <path d="m8.25 10.75 3.75 3.75 3.75-3.75" />
    <path d="M5.25 15.75v2a1.5 1.5 0 0 0 1.5 1.5h10.5a1.5 1.5 0 0 0 1.5-1.5v-2" />
  </LineIcon>
);

export const cropImageIcon = (
  <LineIcon>
    <path d="M8 5v10a1 1 0 0 0 1 1h10" />
    <path d="M5 8h10a1 1 0 0 1 1 1v10" />
  </LineIcon>
);

export const checkIcon = (
  <LineIcon size={18}>
    <path d="m6.5 12 3.25 3.25 7.75-7.75" />
  </LineIcon>
);

export const removeReferenceIcon = (
  <LineIcon size={12}>
    <path d="M7.5 7.5 16.5 16.5" />
    <path d="M16.5 7.5 7.5 16.5" />
  </LineIcon>
);

export const settingsSlidersIcon = (
  <LineIcon>
    <path d="M4 7.5h4.5" />
    <path d="M13 7.5h7" />
    <circle cx="10.75" cy="7.5" r="2.25" />
    <path d="M4 16.5h7" />
    <path d="M15.5 16.5H20" />
    <circle cx="13.25" cy="16.5" r="2.25" />
  </LineIcon>
);

export const settingsGearIcon = (
  <LineIcon size={20}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
  </LineIcon>
);

export const sendIcon = (
  <LineIcon>
    <path d="M5 11.75 18.25 5.5a.7.7 0 0 1 .95.82l-3.85 12.9a.7.7 0 0 1-1.26.18l-3.05-4.65-4.98-1.72a.7.7 0 0 1-.06-1.28Z" />
    <path d="m11.05 14.7 3.7-3.7" />
  </LineIcon>
);

export const stopIcon = (
  <LineIcon>
    <path d="M8.25 8.25h7.5v7.5h-7.5Z" />
  </LineIcon>
);

export const chevronDownIcon = (className?: string) => (
  <LineIcon className={className} size={18}>
    <path d="m7.25 9 4.75 4.75L16.75 9" />
  </LineIcon>
);

export const gridViewIcon = (
  <LineIcon size={20}>
    <rect x="4" y="4" width="6.5" height="6.5" rx="1.25" />
    <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.25" />
    <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.25" />
    <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.25" />
  </LineIcon>
);

export const browsePreviousIcon = (
  <LineIcon size={18}>
    <path d="m14.5 6.5-5.5 5.5 5.5 5.5" />
  </LineIcon>
);
export const browseNextIcon = (
  <LineIcon size={18}>
    <path d="m9.5 6.5 5.5 5.5-5.5 5.5" />
  </LineIcon>
);
export const browseUpIcon = (
  <LineIcon size={18}>
    <path d="m6.5 14.5 5.5-5.5 5.5 5.5" />
  </LineIcon>
);
export const browseDownIcon = (
  <LineIcon size={18}>
    <path d="m6.5 9.5 5.5 5.5 5.5-5.5" />
  </LineIcon>
);

export const locateImageIcon = (
  <LineIcon size={20}>
    <circle cx="12" cy="12" r="3.25" />
    <path d="M12 4.25v2.5M12 17.25v2.5M4.25 12h2.5M17.25 12h2.5" />
  </LineIcon>
);

export const zoomInIcon = (
  <LineIcon size={18}>
    <circle cx="11" cy="11" r="6.25" />
    <path d="m19.5 19.5-3.85-3.85" />
    <path d="M11 8.25v5.5M8.25 11h5.5" />
  </LineIcon>
);

export const zoomOutIcon = (
  <LineIcon size={18}>
    <circle cx="11" cy="11" r="6.25" />
    <path d="m19.5 19.5-3.85-3.85" />
    <path d="M8.25 11h5.5" />
  </LineIcon>
);
