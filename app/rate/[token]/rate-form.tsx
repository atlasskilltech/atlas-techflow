"use client";

import { useState } from "react";
import { CheckCircle2, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { cn } from "@/lib/utils";

const LABELS = ["", "Very poor", "Poor", "Okay", "Good", "Excellent"];

export function RateForm({ token, initial, alreadyRated }: { token: string; initial: number; alreadyRated: boolean }) {
  const [score, setScore] = useState(initial);
  const [comment, setComment] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "done">("idle");
  const [error, setError] = useState("");

  const submit = async () => {
    if (!score) return setError("Pick a score from 1 to 5.");
    setState("saving");
    setError("");
    const res = await fetch("/api/rate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, score, comment }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setState("idle");
      return setError(data.error ?? "Could not save your rating.");
    }
    setState("done");
  };

  if (state === "done") {
    return (
      <div className="mt-6 flex items-start gap-2 rounded-lg bg-primary/10 p-4 text-sm text-foreground">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <span>Thank you — your rating of {score}/5 is saved.</span>
      </div>
    );
  }

  return (
    <div className="mt-5">
      {alreadyRated && <p className="mb-3 text-xs text-muted">You rated this already. Submitting again replaces it.</p>}
      <div className="flex gap-1.5" role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={score === n}
            onClick={() => setScore(n)}
            className={cn(
              "flex flex-1 flex-col items-center gap-0.5 rounded-lg border px-1 py-2 text-xs transition-colors",
              score >= n && score > 0 ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted hover:border-primary/50",
            )}
          >
            <Star className={cn("h-5 w-5", score >= n ? "fill-primary text-primary" : "text-muted")} />
            <span className="font-semibold">{n}</span>
          </button>
        ))}
      </div>
      <p className="mt-2 h-4 text-center text-xs text-muted">{score ? LABELS[score] : ""}</p>
      <Textarea
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        placeholder="Anything to add? (optional)"
        className="mt-3"
        rows={3}
        maxLength={1000}
      />
      {error && <p className="mt-2 text-xs text-red">{error}</p>}
      <Button className="mt-4 w-full" disabled={state === "saving"} onClick={submit}>
        {state === "saving" ? "Saving…" : "Submit rating"}
      </Button>
    </div>
  );
}
