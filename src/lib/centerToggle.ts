/**
 * The rail's service icons (gbrain, Sentry, Administration) open a view in
 * the centre pane; clicking the icon of the view already showing closes it.
 */
export function isShowing<V extends string, T extends string>(
  center: V | null, view: V, tab?: T, currentTab?: T,
): boolean {
  return center === view && (tab === undefined || tab === currentTab);
}

/** The centre view after clicking the icon for `view` (and `tab`, if any). */
export function toggledCenter<V extends string, T extends string>(
  center: V | null, view: V, tab?: T, currentTab?: T,
): V | null {
  return isShowing(center, view, tab, currentTab) ? null : view;
}
