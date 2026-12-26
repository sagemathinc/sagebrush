/** The keyboard on `to` again once a window over the page has closed, unless it's somewhere by then: the browser says
 *  that a dialog closed a moment after it did, and whoever pressed the message box meanwhile stays there. `to` is asked
 *  only when it's needed, as what was there may have been drawn anew. */
export function focusBack(to: () => HTMLElement | null | undefined, how?: FocusOptions) {
  const at = document.activeElement;
  if (!at || at === document.body) to()?.focus(how);
}
