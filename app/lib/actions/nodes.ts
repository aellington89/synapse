"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { type ActionState, buildFieldErrors } from "@/lib/actions/state";
import { db } from "@/lib/db";
import { isUniqueViolation, reason } from "@/lib/db/errors";
import { NODE_TYPE_LABELS, type NodeType } from "@/lib/graph/node-types";
import { createNode, findSameName } from "@/lib/nodes/nodes";
import { nodeInputSchema } from "@/lib/validations/node";

/**
 * The Add form's action. It checks the form first, so a malformed payload never reaches the
 * database, then saves the node and opens its page. A universe whose name is taken (ignoring case,
 * `nodes_unique_name`) is refused with a link to the one already in Synapse; any other failure is
 * logged with pg's own error and answered "Couldn't save. Try again." A save revalidates the
 * Library, so Back doesn't show it from Next's client cache without the new node. #44 adds its
 * session check.
 */
export async function createNodeAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = nodeInputSchema.safeParse({
    type: formData.get("type"),
    title: formData.get("title"),
    year: formData.get("year"),
  });
  if (!parsed.success) {
    return { success: false, errors: buildFieldErrors(parsed.error.issues), message: "" };
  }
  const input = parsed.data;

  let id: string;
  try {
    ({ id } = await createNode(db, input));
  } catch (error) {
    if (isUniqueViolation(error, "nodes_unique_name"))
      return duplicateName(input.type, input.title);
    return couldNotSave(error);
  }

  // After the `try`, since `redirect` throws. From a form action, it's a client-side navigation,
  // and `revalidatePath` purges the client cache, which back/forward would otherwise serve.
  revalidatePath("/library");
  redirect(`/nodes/${id}`);
}

/**
 * The refusal of a name already taken in a type that keeps names unique (of the types the form
 * offers, only universe), with the node already in Synapse for the form's link. Looked up on
 * `db`, not in a transaction, since the violation would have aborted it (`app/lib/nodes/nodes.ts`).
 * If it's gone by now, the message names what was typed, unlinked.
 */
async function duplicateName(type: NodeType, title: string): Promise<ActionState> {
  let existing: { id: string; title: string } | undefined;
  try {
    [existing] = await findSameName(db, type, title);
  } catch (error) {
    return couldNotSave(error);
  }
  const label = NODE_TYPE_LABELS[type].toLowerCase();
  return {
    success: false,
    errors: {},
    message: `A ${label} called "${existing?.title ?? title}" is already in Synapse`,
    ...(existing && { existing: { id: existing.id, title: existing.title } }),
  };
}

/** Any other failure: pg's own error in the log, since the form shows none of it. */
function couldNotSave(error: unknown): ActionState {
  console.error(`createNodeAction: ${reason(error)}`);
  return { success: false, errors: {}, message: "Couldn't save. Try again." };
}
