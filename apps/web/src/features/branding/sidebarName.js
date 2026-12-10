/**
 * The name in the sidebar: the school's display name, or its short name when the display name is too
 * long to read well there (more than SIDEBAR_NAME_MAX characters). Without a short name the display
 * name stays (it wraps). The full name is kept as the tooltip.
 */
export const SIDEBAR_NAME_MAX = 22;

export function sidebarName(displayName, shortName, max = SIDEBAR_NAME_MAX) {
  const full = (displayName ?? '').trim();
  const short = (shortName ?? '').trim();
  return full.length > max && short ? short : full;
}
