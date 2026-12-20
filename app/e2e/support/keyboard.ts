// Keyboard helpers for the end-to-end suite, so a spec reaches a control the way a keyboard user
// would, and fails if the tab order doesn't get there.

import { expect, type Locator, type Page } from "@playwright/test";

/** Presses Tab until `target` has focus, as a keyboard user would, giving up after `max`. */
export async function tabTo(page: Page, target: Locator, max = 20) {
  for (let presses = 0; presses < max; presses++) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  await expect(target).toBeFocused();
}
