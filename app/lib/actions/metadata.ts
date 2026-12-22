"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import type { ActionState } from "@/lib/actions/state";
import { db } from "@/lib/db";
import { addTitleFromProvider } from "@/lib/metadata/add-title";
import {
  failureReason,
  ProviderNotFound,
  ProviderRecordUnusable,
  ProviderUnavailable,
} from "@/lib/metadata/http";
import { addInputSchema } from "@/lib/validations/metadata";

/**
 * Adds the search result whose `source` and `externalId` were posted, and opens its page, or opens
 * the node that already has that id. It takes nothing else from the browser: the add path fetches
 * the title's details itself. Every answer is a `message`, since the form's inputs are hidden and
 * a field's error would show nowhere. #44 adds its session check.
 */
export async function addFromSearchAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = addInputSchema.safeParse({
    source: formData.get("source"),
    externalId: formData.get("externalId"),
  });
  if (!parsed.success) return refusal(parsed.error.issues[0].message);

  let nodeId: string;
  try {
    ({ nodeId } = await addTitleFromProvider(db, parsed.data));
  } catch (error) {
    console.error(`addFromSearchAction: ${failureReason(error)}`);
    return refusal(failureMessage(error));
  }

  // After the `try`, and revalidated first, as `createNodeAction` does (`lib/actions/nodes.ts`).
  revalidatePath("/library");
  redirect(`/nodes/${nodeId}`);
}

function refusal(message: string): ActionState {
  return { success: false, errors: {}, message };
}

/** What the form says of a failed add. The log has the rest. */
function failureMessage(error: unknown): string {
  if (error instanceof ProviderUnavailable) {
    return `${error.provider} isn't responding. Try again.`;
  }
  if (error instanceof ProviderNotFound) return `${error.provider} no longer has this title`;
  if (error instanceof ProviderRecordUnusable) {
    return `${error.provider}'s record for this title can't be added`;
  }
  return "Couldn't add. Try again.";
}
