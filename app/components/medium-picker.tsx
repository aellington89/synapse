"use client";

import { useId } from "react";

import { NodeTypeIcon } from "@/components/node-type-icon";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { NODE_TYPE_LABELS } from "@/lib/graph/node-types";

/** The media with a provider to search. #86 adds Book, and 1.5 (#8) the rest. */
const SEARCHED = ["film", "tv"] as const;

export type SearchedMedium = (typeof SEARCHED)[number];

/** What you're adding: a medium to search for, or something to add by hand. */
export type Medium = SearchedMedium | "other";

/** Asks what you're adding. One is always chosen, and `disabled` keeps it chosen. */
export function MediumPicker({
  value,
  onValueChange,
  disabled,
}: {
  value: Medium;
  onValueChange: (next: Medium) => void;
  disabled: boolean;
}) {
  const labelId = useId();
  return (
    <div className="flex flex-col gap-2">
      <span id={labelId} className="text-sm font-medium">
        What are you adding?
      </span>
      <ToggleGroup
        variant="outline"
        // The pressed fill alone is too faint to see in the light theme.
        className="**:aria-pressed:border-primary"
        aria-labelledby={labelId}
        disabled={disabled}
        value={[value]}
        // Pressing the chosen one again gives an empty list, which is ignored, so it stays chosen.
        onValueChange={([next]) => next && onValueChange(next as Medium)}
      >
        {SEARCHED.map((medium) => (
          <ToggleGroupItem key={medium} value={medium}>
            <NodeTypeIcon type={medium} />
            {NODE_TYPE_LABELS[medium]}
          </ToggleGroupItem>
        ))}
        <ToggleGroupItem value="other">Something else</ToggleGroupItem>
      </ToggleGroup>
    </div>
  );
}
