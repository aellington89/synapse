// What a server action gives back to its form, after finance-stack/app/lib/actions/utils.ts at
// d6b76d9. Kept out of the actions' own files, since a "use server" file may export only async
// functions.

/**
 * A failed action's answer: each field's messages in `errors`, keyed by its name, or one for the
 * form in `message`. `existing` is the node a refused duplicate already is, for the form's link.
 * A successful action redirects instead of answering.
 */
export interface ActionState {
  success: boolean;
  errors: Record<string, string[]>;
  message: string;
  existing?: { id: string; title: string };
}

/** A form's action, as `useActionState` calls it. */
export type FormAction = (prev: ActionState, formData: FormData) => Promise<ActionState>;

/** A zod error's issues as `ActionState.errors`, by the field each names first. */
export function buildFieldErrors(
  issues: { path: PropertyKey[]; message: string }[],
): Record<string, string[]> {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of issues) {
    const field = String(issue.path[0]);
    if (!fieldErrors[field]) fieldErrors[field] = [];
    fieldErrors[field].push(issue.message);
  }
  return fieldErrors;
}
