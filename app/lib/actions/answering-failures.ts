import { unstable_isUnrecognizedActionError, unstable_rethrow } from "next/navigation";

import type { FormAction } from "@/lib/actions/state";

// Runs in the browser, inside the form that wraps its action with it, not on the server like the
// actions beside it.

/**
 * `action`, answering for it when it can't answer itself. Without this, useActionState throws the
 * rejection to (app)/error.tsx, which says the page couldn't load and drops what was typed. The
 * redirect that ends a save reaches the client as a rejection too, so Next's own errors go on
 * through. The cost: the form no longer posts before hydration.
 *
 * A page older than the running build posts an action id the server no longer knows, since ids
 * change between builds, so trying again can't work until the page is reloaded. Any other
 * rejection, such as an unreachable server, may pass, so it says to try again.
 *
 * `verb` is what the form does, as its messages say it ("Couldn't save"), and `label` names the
 * form in the log.
 */
export function answeringFailures(
  action: FormAction,
  { label, verb }: { label: string; verb: string },
): FormAction {
  return async (prev, formData) => {
    try {
      return await action(prev, formData);
    } catch (error) {
      unstable_rethrow(error);
      console.error(`${label}: the action didn't answer`, error);
      const message = unstable_isUnrecognizedActionError(error)
        ? `Synapse has been updated since this page opened. Reload the page, then ${verb} again.`
        : `Couldn't ${verb}. Try again.`;
      return { success: false, errors: {}, message };
    }
  };
}
