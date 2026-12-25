"use client";

import Link from "next/link";
import { Fragment, useActionState, useEffect, useId, useMemo, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { answeringFailures } from "@/lib/actions/answering-failures";
import type { ActionState, FormAction } from "@/lib/actions/state";
import {
  type BY_HAND_TYPES,
  ENTITY_TYPES,
  hasYear,
  NODE_TYPE_LABELS,
  TITLE_TYPES,
} from "@/lib/graph/node-types";

type ByHandType = (typeof BY_HAND_TYPES)[number];

/** The Type select's groups, in BY_HAND_TYPES's order. Universe stands alone, unheaded. */
const TYPE_GROUPS: { heading?: string; types: readonly ByHandType[] }[] = [
  { heading: "Titles", types: TITLE_TYPES },
  { heading: "Creators", types: ENTITY_TYPES },
  { types: ["universe"] },
];

const INITIAL_STATE: ActionState = { success: false, errors: {}, message: "" };

/**
 * The Add form. It takes its action as a prop, so a test can pass a fake: the page passes
 * `createNodeAction`, which checks everything again and redirects to the new node's page.
 *
 * The fields are controlled, so React's reset of a form after its action never clears what was
 * typed, and the hidden `type` input posts what the select shows. Year is only on the form for a
 * title: changing to an entity or a universe clears it, and the form then posts no year.
 *
 * `initialType` and `initialTitle` are what the fields start with, from a search that didn't find
 * the title. Given a title, the form takes focus as it appears, since what opened it has gone.
 *
 * `onPendingChange` is told when a save starts and when it's answered.
 */
export function NodeForm({
  action,
  initialType = "film",
  initialTitle,
  onPendingChange,
}: {
  action: FormAction;
  initialType?: ByHandType;
  initialTitle?: string;
  onPendingChange?: (pending: boolean) => void;
}) {
  const guarded = useMemo(
    () => answeringFailures(action, { label: "NodeForm", verb: "save" }),
    [action],
  );
  const [state, formAction, pending] = useActionState(guarded, INITIAL_STATE);
  const [type, setType] = useState<ByHandType>(initialType);
  const [title, setTitle] = useState(initialTitle ?? "");
  const [year, setYear] = useState("");
  // The fields whose messages in `answer` a change of type has made stale, hidden until the next
  // answer. Without this, Year's message came back with the field, on a blank year.
  const [stale, setStale] = useState({ answer: INITIAL_STATE, fields: [] as string[] });
  const errors =
    state === stale.answer
      ? Object.fromEntries(
          Object.entries(state.errors).filter(([field]) => !stale.fields.includes(field)),
        )
      : state.errors;
  const formRef = useRef<HTMLFormElement>(null);
  const id = useId();
  const ids = {
    type: `${id}-type`,
    title: `${id}-title`,
    year: `${id}-year`,
    yearHint: `${id}-year-hint`,
  };

  useEffect(() => onPendingChange?.(pending), [onPendingChange, pending]);

  // When an answer arrives, focus its first field to fix, whose description reads out the
  // message, or else Add. Without this, focus is lost: disabling the focused Add while it saves
  // sends focus to <body>, and the field messages aren't in a live region.
  useEffect(() => {
    if (state === INITIAL_STATE) return;
    const form = formRef.current;
    (
      form?.querySelector<HTMLElement>('[aria-invalid="true"]') ??
      form?.querySelector<HTMLElement>('button[type="submit"]')
    )?.focus();
  }, [state]);

  function changeType(next: ByHandType) {
    setType(next);
    if (!hasYear(next)) setYear("");
    // Type's message was about the type replaced, and Year's about a year now cleared. Title keeps
    // its input, so it keeps its message.
    const nowStale = hasYear(next) ? ["type"] : ["type", "year"];
    setStale((prev) => ({
      answer: state,
      fields: [...new Set([...(prev.answer === state ? prev.fields : []), ...nowStale])],
    }));
  }

  return (
    <form ref={formRef} action={formAction} className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <Label htmlFor={ids.type}>Type</Label>
        <input type="hidden" name="type" value={type} />
        <Select
          value={type}
          onValueChange={(next) => next && changeType(next)}
          items={NODE_TYPE_LABELS}
        >
          <SelectTrigger id={ids.type} className="w-full" {...fieldAria(ids.type, errors.type)}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TYPE_GROUPS.map(({ heading, types }, index) => (
              <Fragment key={types[0]}>
                {index > 0 && <SelectSeparator />}
                <SelectGroup>
                  {heading && <SelectLabel>{heading}</SelectLabel>}
                  {types.map((value) => (
                    <SelectItem key={value} value={value}>
                      {NODE_TYPE_LABELS[value]}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </Fragment>
            ))}
          </SelectContent>
        </Select>
        <FieldError id={ids.type} messages={errors.type} />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={ids.title}>{hasYear(type) ? "Title" : "Name"}</Label>
        <Input
          id={ids.title}
          name="title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          // Enter held on the button that opened the form repeats here, and would save it at once.
          onKeyDown={(event) => {
            if (event.key === "Enter" && event.repeat) event.preventDefault();
          }}
          autoComplete="off"
          autoFocus={initialTitle !== undefined}
          {...fieldAria(ids.title, errors.title)}
        />
        <FieldError id={ids.title} messages={errors.title} />
      </div>

      {hasYear(type) && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={ids.year}>Year</Label>
          {/* Text, not a number field, so "300 BCE" can be typed and every entry reaches the
              server's checks. */}
          <Input
            id={ids.year}
            name="year"
            type="text"
            value={year}
            onChange={(event) => setYear(event.target.value)}
            autoComplete="off"
            {...fieldAria(ids.year, errors.year, ids.yearHint)}
          />
          <p id={ids.yearHint} className="text-sm text-muted-foreground">
            For example, 1999 or 300 BCE
          </p>
          <FieldError id={ids.year} messages={errors.year} />
        </div>
      )}

      {state.message && (
        <div role="alert" className="flex flex-col gap-1 text-sm">
          <p className="text-destructive">{state.message}</p>
          {state.existing && (
            <Link
              href={`/nodes/${state.existing.id}`}
              className="self-start underline underline-offset-4"
            >
              Open it
            </Link>
          )}
        </div>
      )}

      <div>
        <SubmitButton />
      </div>
    </form>
  );
}

/** A field's validity and description: its hint, if any, then its message, if it has one. */
function fieldAria(fieldId: string, messages: string[] | undefined, hintId?: string) {
  const describedBy = [hintId, messages?.length ? `${fieldId}-error` : undefined]
    .filter(Boolean)
    .join(" ");
  return {
    "aria-invalid": messages?.length ? true : undefined,
    "aria-describedby": describedBy || undefined,
  };
}

/** A field's first message, beside it. */
function FieldError({ id, messages }: { id: string; messages: string[] | undefined }) {
  if (!messages?.length) return null;
  return (
    <p id={`${id}-error`} className="text-sm text-destructive">
      {messages[0]}
    </p>
  );
}

/**
 * Disabled while the form saves. A disabled default button also blocks Enter, since the HTML
 * standard's implicit submission does nothing then, so a double click or a second Enter saves
 * once.
 */
function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending ? "Adding…" : "Add"}
    </Button>
  );
}
