// Both sidebars have fixed-height rows. Keep a small buffer on either side
// so wheel scrolling does not mount every thumbnail in a project.
export const getVirtualRange = ({
  itemCount,
  scrollTop,
  viewportHeight,
  rowHeight,
}: {
  itemCount: number;
  scrollTop: number;
  viewportHeight: number;
  rowHeight: number;
}) => {
  const maxScroll = Math.max(0, itemCount * rowHeight - viewportHeight);
  const top = Math.min(Math.max(0, scrollTop), maxScroll);
  const overscan = 6;
  return {
    startIndex: Math.max(0, Math.floor(top / rowHeight) - overscan),
    endIndex: Math.min(
      itemCount,
      Math.ceil((top + viewportHeight) / rowHeight) + overscan,
    ),
  };
};
