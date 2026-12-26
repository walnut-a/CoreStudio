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

export const fileIcon = (
  <LineIcon>
    <path d="M5 4a2 2 0 0 1 2-2h7l5 5v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM14 2v6h5M9 13h6M9 17h4" />
  </LineIcon>
);

export const audioIcon = (
  <LineIcon>
    <path d="M9 17V5l11-2v12M9 9l11-2" />
    <ellipse cx="6" cy="18" rx="3" ry="2.5" />
    <ellipse cx="17" cy="16" rx="3" ry="2.5" />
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

export const helpIcon = (
  <LineIcon>
    <circle cx="12" cy="12" r="8.75" />
    <path d="M9.4 9.2a2.63 2.63 0 0 1 5.2.52c0 2.19-2.6 2.25-2.6 4" />
    <circle cx="12" cy="16.65" r="1" fill="currentColor" stroke="none" />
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
    <rect x="6" y="6" width="12" height="12" rx="1.5" />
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

export const openAlongsideIcon = (
  <LineIcon>
    <rect x="3" y="5" width="7.25" height="14" rx="1.75" />
    <rect x="13.75" y="5" width="7.25" height="14" rx="1.75" />
  </LineIcon>
);

export const quickLookIcon = (
  <LineIcon>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
    <circle cx="12" cy="12" r="3" />
  </LineIcon>
);

export const sourceLinkIcon = (
  <LineIcon>
    <path d="m9.5 8 3-3a4.6 4.6 0 0 1 6.5 6.5l-3 3M14.5 16l-3 3A4.6 4.6 0 0 1 5 12.5l3-3M8.5 15.5l7-7" />
  </LineIcon>
);

export const playIcon = (
  <LineIcon>
    <path d="M7 5.75a1 1 0 0 1 1.5-.87l10.75 6.25a1 1 0 0 1 0 1.74L8.5 19.12a1 1 0 0 1-1.5-.87Z" />
  </LineIcon>
);

export const paneGripIcon = (
  <LineIcon>
    <path
      strokeWidth="3"
      d="M8.5 6h.01M15.5 6h.01M8.5 12h.01M15.5 12h.01M8.5 18h.01M15.5 18h.01"
    />
  </LineIcon>
);
export const paneMinimizeIcon = (
  <LineIcon>
    <path d="M5 12h14" />
  </LineIcon>
);
export const paneCollapseIcon = (
  <LineIcon>
    <path d="M4 9h5V4M15 4v5h5M20 15h-5v5M9 20v-5H4" />
  </LineIcon>
);
export const paneExpandIcon = (
  <LineIcon>
    <path d="M4 10V5h5M15 5h5v5M20 14v5h-5M9 19H4v-5" />
  </LineIcon>
);

export const addToCanvasIcon = (
  <LineIcon>
    <path d="M11 19H5.5A2.5 2.5 0 0 1 3 16.5v-9A2.5 2.5 0 0 1 5.5 5h13A2.5 2.5 0 0 1 21 7.5V11" />
    <path d="M17.5 13.5v7M14 17h7" />
  </LineIcon>
);

export const snapshotIcon = (
  <LineIcon>
    <path d="M5 7h2.75l1.5-2.5h5.5l1.5 2.5H19a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z" />
    <circle cx="12" cy="13" r="3.25" />
  </LineIcon>
);

export const popoutIcon = (
  <LineIcon>
    <path d="M10 18.5H5.5a2.5 2.5 0 0 1-2.5-2.5V7a2.5 2.5 0 0 1 2.5-2.5h12A2.5 2.5 0 0 1 20 7v2" />
    <rect x="12.5" y="12" width="9" height="7.5" rx="1.5" />
  </LineIcon>
);

export const refreshIcon = (
  <LineIcon>
    <path d="M19.5 10a7.75 7.75 0 1 0-.75 6M19.5 5v5h-5" />
  </LineIcon>
);

export const locateImageIcon = (
  <LineIcon size={20}>
    <circle cx="12" cy="12" r="3.25" />
    <path d="M12 4.25v2.5M12 17.25v2.5M4.25 12h2.5M17.25 12h2.5" />
  </LineIcon>
);

export const actualSizeIcon = (
  <LineIcon>
    <path d="M3 8V4h4m10 0h4v4M3 16v4h4m10 0h4v-4M6 10l2-2v8m7-6 2-2v8M12 10v.2m0 3.8v.2" />
  </LineIcon>
);
export const fitImageIcon = (
  <LineIcon>
    <path d="M3 8V4h4m10 0h4v4M3 16v4h4m10 0h4v-4" />
    <rect x="7" y="9" width="10" height="6" rx="1" />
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

export const toolSelectIcon = (
  <LineIcon size={18}>
    <path d="M5.5 4.5 10.75 19l2.4-5.4 5.35-2.35L5.5 4.5Z" />
  </LineIcon>
);

export const toolHandIcon = (
  <LineIcon size={18}>
    <path d="M18 11.5V6.75a1.25 1.25 0 0 0-2.5 0V11" />
    <path d="M15.5 10.5V5.25a1.25 1.25 0 0 0-2.5 0v5.5" />
    <path d="M13 10.5V4.75a1.25 1.25 0 0 0-2.5 0v6.25" />
    <path d="M10.5 11.25V7.5a1.25 1.25 0 0 0-2.5 0v6.25l-1.35-1.5a1.3 1.3 0 0 0-2 1.65l2.7 4.25A4.25 4.25 0 0 0 10.95 20h2.55a4.5 4.5 0 0 0 4.5-4.5v-4Z" />
  </LineIcon>
);

export const toolRectangleIcon = (
  <LineIcon size={18}>
    <rect x="4.5" y="5.5" width="15" height="13" rx="2.25" />
  </LineIcon>
);

export const toolDiamondIcon = (
  <LineIcon size={18}>
    <path d="M12 4.25 19.75 12 12 19.75 4.25 12 12 4.25Z" />
  </LineIcon>
);

export const toolEllipseIcon = (
  <LineIcon size={18}>
    <circle cx="12" cy="12" r="7.5" />
  </LineIcon>
);

export const toolArrowIcon = (
  <LineIcon size={18}>
    <path d="M5.5 18.5 18.5 5.5" />
    <path d="M10.5 5.5h8v8" />
  </LineIcon>
);

export const toolLineIcon = (
  <LineIcon size={18}>
    <path d="M5.5 18.5 18.5 5.5" />
  </LineIcon>
);

export const toolFreedrawIcon = (
  <LineIcon size={18}>
    <path d="M15.75 5.25 18.75 8.25 8.75 18.25 4.75 19.25 5.75 15.25 15.75 5.25Z" />
    <path d="m13.5 7.5 3 3" />
  </LineIcon>
);

export const toolTextIcon = (
  <LineIcon size={18}>
    <path d="M5.5 6.25h13" />
    <path d="M12 6.25v12" />
    <path d="M9 18.25h6" />
  </LineIcon>
);

export const toolEraserIcon = (
  <LineIcon size={18}>
    <path d="m7.25 19.25-3.25-3.25a1.75 1.75 0 0 1 0-2.5l8.25-8.25a1.75 1.75 0 0 1 2.5 0l5 5a1.75 1.75 0 0 1 0 2.5l-6.5 6.5H7.25Z" />
    <path d="M12.5 19.25h7.25" />
    <path d="m9 10.5 5.25 5.25" />
  </LineIcon>
);

export const toolMoreIcon = (
  <LineIcon size={18}>
    <circle cx="6.5" cy="12" r="1.25" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.25" fill="currentColor" stroke="none" />
    <circle cx="17.5" cy="12" r="1.25" fill="currentColor" stroke="none" />
  </LineIcon>
);

export const toolImageIcon = (
  <LineIcon size={18}>
    <rect x="4" y="5" width="16" height="14" rx="2.25" />
    <path d="m5.5 16.5 4.25-4.25 3.25 3.25 2.25-2.25 3.25 3.25" />
    <circle cx="15.25" cy="9.25" r="1.1" fill="currentColor" stroke="none" />
  </LineIcon>
);

export const toolStickyNoteIcon = (
  <LineIcon size={18}>
    <path d="M5 5.5a1.5 1.5 0 0 1 1.5-1.5h11A1.5 1.5 0 0 1 19 5.5v8.75L14.25 19H6.5A1.5 1.5 0 0 1 5 17.5v-12Z" />
    <path d="M14 19v-4.25a.75.75 0 0 1 .75-.75H19" />
  </LineIcon>
);

export const toolFrameIcon = (
  <LineIcon size={18}>
    <path d="M7.5 4v16M16.5 4v16M4 7.5h16M4 16.5h16" />
  </LineIcon>
);

export const toolLassoIcon = (
  <LineIcon size={18}>
    <ellipse cx="12" cy="10.5" rx="7" ry="5" />
    <path d="M9.5 15.25c0 2.25 1.75 3.75 4 3.75" />
    <circle cx="9.5" cy="15.25" r="1.35" fill="currentColor" stroke="none" />
  </LineIcon>
);

export const toolLaserIcon = (
  <LineIcon size={18}>
    <path d="m14.75 9.25-9 9" />
    <circle cx="15.75" cy="8.25" r="1.75" />
    <path d="M15.75 3.5v1.5M20.5 8.25H19M19.25 4.75l-1 1" />
  </LineIcon>
);

export const toolBucketFillIcon = (
  <LineIcon size={18}>
    <path d="m12.75 5.25 5.75 5.75a1.5 1.5 0 0 1 0 2.12l-3.88 3.88a1.5 1.5 0 0 1-2.12 0L6.75 11.25a1.5 1.5 0 0 1 0-2.12l3.88-3.88a1.5 1.5 0 0 1 2.12 0Z" />
    <path d="m9.5 6.5 2-2" />
    <path d="M19 15.5c.85 1.2 1.25 2 1.25 2.75a1.5 1.5 0 1 1-3 0c0-.75.4-1.55 1.25-2.75h.5Z" />
  </LineIcon>
);

export const toolAutoShapeIcon = (
  <LineIcon size={18}>
    <rect x="4.5" y="9.5" width="9.5" height="9.5" rx="2" />
    <path d="M16.5 4.25 17.5 6.5l2.25 1-2.25 1-1 2.25-1-2.25-2.25-1 2.25-1 1-2.25Z" />
  </LineIcon>
);

export const toolEmbedIcon = (
  <LineIcon size={18}>
    <rect x="3.75" y="5" width="16.5" height="14" rx="2.25" />
    <path d="m9.75 10-2 2 2 2M14.25 10l2 2-2 2" />
  </LineIcon>
);

export const toolMermaidIcon = (
  <LineIcon size={18}>
    <rect x="4" y="4.5" width="6.5" height="5" rx="1.25" />
    <rect x="13.5" y="14.5" width="6.5" height="5" rx="1.25" />
    <rect x="4" y="14.5" width="6.5" height="5" rx="1.25" />
    <path d="M7.25 9.5v5M7.25 12h9.5v2.5" />
  </LineIcon>
);

export const toolLockIcon = (
  <LineIcon size={18}>
    <rect x="5.5" y="10.75" width="13" height="8.75" rx="2" />
    <path d="M8.5 10.75V8a3.5 3.5 0 0 1 7 0v2.75" />
  </LineIcon>
);

export const toolbarCaretIcon = (
  <LineIcon size={10}>
    <path d="m7 14 5-5 5 5" />
  </LineIcon>
);

export const themeLightIcon = (
  <LineIcon>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.75v2M12 19.25v2M4.75 4.75l1.4 1.4M17.85 17.85l1.4 1.4M2.75 12h2M19.25 12h2M4.75 19.25l1.4-1.4M17.85 6.15l1.4-1.4" />
  </LineIcon>
);

export const themeDarkIcon = (
  <LineIcon>
    <path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10Z" />
  </LineIcon>
);
