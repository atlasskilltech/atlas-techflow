"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Download, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Switch, Textarea } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { useToast } from "@/components/ui/toast";
import {
  DIMENSIONS,
  QUESTION_TYPES,
  REDUCED_OPTIONS,
  SUGGESTED_QUESTIONS,
  newQuestionId,
  type Dimension,
  type QuestionType,
  type SurveyDef,
  type SurveyQuestion,
} from "@/lib/survey/def";
import { PortalsEditor } from "./portals-editor";

/** A list of short names: chips with × and reorder, plus a box to add more. */
function ChipList({ items, onChange, placeholder, disabled }: { items: string[]; onChange: (v: string[]) => void; placeholder: string; disabled?: boolean }) {
  const [text, setText] = useState("");
  const add = () => {
    const v = text.trim();
    if (v && !items.includes(v)) onChange([...items, v]);
    setText("");
  };
  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {items.map((p, i) => (
          <span key={p} className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-2 py-0.5 pl-2.5 pr-1 text-xs text-foreground">
            {p}
            {!disabled && (
              <>
                {i > 0 && (
                  <button type="button" className="rounded p-0.5 text-muted hover:text-primary" aria-label={`Move ${p} earlier`} onClick={() => onChange(move(items, i, -1))}>
                    <ArrowUp className="h-3 w-3 -rotate-90" />
                  </button>
                )}
                <button type="button" className="rounded p-0.5 text-muted hover:text-red" aria-label={`Remove ${p}`} onClick={() => onChange(items.filter((x) => x !== p))}>
                  <X className="h-3 w-3" />
                </button>
              </>
            )}
          </span>
        ))}
      </div>
      {!disabled && (
        <div className="mt-2 flex gap-2">
          <Input
            value={text}
            placeholder={placeholder}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
            className="h-8 max-w-xs text-sm"
          />
          <Button size="sm" variant="outline" onClick={add} disabled={!text.trim()}>
            <Plus className="h-3.5 w-3.5" /> Add
          </Button>
        </div>
      )}
    </div>
  );
}

function move<T>(list: T[], i: number, by: number): T[] {
  const j = i + by;
  if (j < 0 || j >= list.length) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/**
 * Edit a survey: title, intro, settings, the portals it covers and its questions.
 * Questions marked "per portal" are asked in a section for every portal the
 * respondent ticks; the rest once, in the Overall section.
 */
export function SurveyBuilder({
  survey,
  onChange,
  locked,
  unsaved = false,
}: {
  survey: SurveyDef;
  onChange: (s: SurveyDef) => void;
  locked: boolean;
  /** The survey on screen has changes not saved yet (said so in exports). */
  unsaved?: boolean;
}) {
  const set = (p: Partial<SurveyDef>) => onChange({ ...survey, ...p });
  const toast = useToast();
  const [exportingPortals, setExportingPortals] = useState(false);
  const [exportingQuestions, setExportingQuestions] = useState(false);
  const exportQuestions = async () => {
    setExportingQuestions(true);
    try {
      const { downloadQuestionsExcel } = await import("@/lib/export/survey");
      await downloadQuestionsExcel(survey, { unsaved });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not export the questions.");
    } finally {
      setExportingQuestions(false);
    }
  };
  const exportPortals = async () => {
    setExportingPortals(true);
    try {
      const { downloadPortalsExcel } = await import("@/lib/export/survey");
      await downloadPortalsExcel(survey, { unsaved });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not export the portals.");
    } finally {
      setExportingPortals(false);
    }
  };
  const setQ = (i: number, p: Partial<SurveyQuestion>) => set({ questions: survey.questions.map((q, j) => (j === i ? { ...q, ...p } : q)) });
  const addQ = (perPortal: boolean) =>
    set({
      questions: [
        ...survey.questions,
        { id: newQuestionId("new", survey.questions.map((q) => q.id)), text: perPortal ? "How … is {portal}?" : "", type: "rating", dimension: "efficiency", perPortal },
      ],
    });
  const groups: { title: string; note: string; per: boolean }[] = [
    { title: "Asked for every portal", note: "One section per portal the respondent uses. Write {portal} where the portal's name goes.", per: true },
    { title: "Asked once (Overall section)", note: "About the portals as a whole, at the end.", per: false },
  ];

  return (
    <div className="grid gap-5">
      {locked && (
        <p className="rounded-lg border border-amber/40 bg-amber-soft px-3 py-2 text-sm text-amber">
          This survey already has answers. Changing or removing questions now makes earlier answers harder to compare; adding portals or fixing wording is fine.
        </p>
      )}
      <Card>
        <CardHeader title="Survey" subtitle="What respondents see first." />
        <CardBody className="grid gap-4">
          <label>
            <span className="mb-1 block text-xs font-medium text-muted">Title</span>
            <Input value={survey.title} maxLength={160} onChange={(e) => set({ title: e.target.value })} />
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-muted">Introduction</span>
            <Textarea rows={3} maxLength={2000} value={survey.intro} onChange={(e) => set({ intro: e.target.value })} />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex items-start justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
              <div>
                <p className="text-sm font-medium text-foreground">Anonymous</p>
                <p className="text-xs text-muted">Name and e-mail aren&apos;t asked for. Department and function still are.</p>
              </div>
              <Switch checked={survey.anonymous} onChange={(v) => set({ anonymous: v })} label="Anonymous survey" />
            </div>
            <label className="rounded-lg border border-border px-3 py-2.5">
              <span className="block text-sm font-medium text-foreground">Cost of one man-hour (₹)</span>
              <span className="block text-xs text-muted">Turns the hours saved into money in the report. An average loaded salary cost per hour.</span>
              <Input
                type="number"
                min={0}
                value={survey.hourlyCost}
                onChange={(e) => set({ hourlyCost: Math.max(0, Number(e.target.value) || 0) })}
                className="mt-1.5 h-8 w-32 text-right"
              />
            </label>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={`Portals / platforms (${survey.portals.length})`}
          subtitle="Respondents tick the ones they use; each gets its own section. A portal's owner(s) skip that: their details come from HRMS and they rate their own portal only."
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={() => void exportPortals()}
              disabled={exportingPortals || !survey.portals.length}
              title={unsaved ? "The portals and owners as on screen, changes not saved yet included" : "The portals and their owners, as an Excel file"}
            >
              <Download className="h-3.5 w-3.5" /> {exportingPortals ? "Exporting…" : "Export"}
            </Button>
          }
        />
        <CardBody>
          <PortalsEditor survey={survey} onChange={set} />
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Functions / areas of work" subtitle="Choices for “Function” in About you. Departments come from HRMS." />
        <CardBody>
          <ChipList items={survey.functions} onChange={(functions) => set({ functions })} placeholder="Add a function" />
        </CardBody>
      </Card>

      {groups.map((g) => (
        <Card key={String(g.per)} className="overflow-hidden">
          <CardHeader
            title={`${g.title} (${survey.questions.filter((q) => q.perPortal === g.per).length})`}
            subtitle={g.note}
            action={
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void exportQuestions()}
                  disabled={exportingQuestions || !survey.questions.length}
                  title={
                    unsaved
                      ? "Every question (both groups) as on screen, changes not saved yet included"
                      : "Every question (both groups), and the survey as respondents see it, as an Excel file"
                  }
                >
                  <Download className="h-3.5 w-3.5" /> {exportingQuestions ? "Exporting…" : "Export questions"}
                </Button>
                <Button size="sm" variant="outline" onClick={() => addQ(g.per)}>
                  <Plus className="h-3.5 w-3.5" /> Add question
                </Button>
              </div>
            }
          />
          <div className="divide-y divide-border">
            {survey.questions.map((q, i) =>
              q.perPortal !== g.per ? null : (
                <QuestionRow
                  key={q.id}
                  q={q}
                  n={survey.questions.slice(0, i + 1).filter((x) => x.perPortal === g.per).length}
                  onChange={(p) => setQ(i, p)}
                  onMove={(by) => set({ questions: move(survey.questions, i, by) })}
                  onRemove={() => set({ questions: survey.questions.filter((_, j) => j !== i) })}
                />
              ),
            )}
          </div>
        </Card>
      ))}
      <div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => set({ questions: SUGGESTED_QUESTIONS.map((q) => ({ ...q, options: q.options ? [...q.options] : undefined })) })}
        >
          <RotateCcw className="h-3.5 w-3.5" /> Use the 12 suggested questions again
        </Button>
      </div>
    </div>
  );
}

function QuestionRow({
  q,
  n,
  onChange,
  onMove,
  onRemove,
}: {
  q: SurveyQuestion;
  n: number;
  onChange: (p: Partial<SurveyQuestion>) => void;
  onMove: (by: number) => void;
  onRemove: () => void;
}) {
  return (
    <div className="grid gap-2 px-4 py-3 sm:px-5">
      <div className="flex items-start gap-2">
        <span className="mt-2 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent text-[11px] font-semibold text-primary">{n}</span>
        <Textarea rows={2} maxLength={300} value={q.text} onChange={(e) => onChange({ text: e.target.value })} aria-label="Question" className="min-h-0 flex-1 text-sm" />
        <div className="flex shrink-0 flex-col">
          <button type="button" className="rounded p-1 text-muted hover:text-primary" aria-label="Move up" onClick={() => onMove(-1)}>
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button type="button" className="rounded p-1 text-muted hover:text-primary" aria-label="Move down" onClick={() => onMove(1)}>
            <ArrowDown className="h-3.5 w-3.5" />
          </button>
          <button type="button" className="rounded p-1 text-muted hover:text-red" aria-label="Remove question" onClick={onRemove}>
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 pl-8">
        <Select
          value={q.type}
          aria-label="Answer type"
          onChange={(e) => {
            const type = e.target.value as QuestionType;
            onChange({ type, options: type === "choice" ? (q.options?.length ? q.options : [...REDUCED_OPTIONS]) : undefined });
          }}
          className="h-8 w-48 text-xs"
        >
          {QUESTION_TYPES.map((t) => (
            <option key={t.type} value={t.type}>
              {t.label}
            </option>
          ))}
        </Select>
        <Select value={q.dimension} aria-label="Measures" onChange={(e) => onChange({ dimension: e.target.value as Dimension })} className="h-8 w-56 text-xs" title="What this question measures, for the report">
          {DIMENSIONS.map((d) => (
            <option key={d.key} value={d.key}>
              Measures: {d.label}
            </option>
          ))}
        </Select>
        <label className="inline-flex items-center gap-1.5 text-xs text-muted">
          <Switch checked={!!q.required} onChange={(v) => onChange({ required: v })} label="Required" /> Required
        </label>
        <label className="inline-flex items-center gap-1.5 text-xs text-muted" title="Asked for every portal, or once overall">
          <Switch checked={q.perPortal} onChange={(v) => onChange({ perPortal: v })} label="Per portal" /> Per portal
        </label>
      </div>
      <div className="pl-8">
        <Input value={q.help ?? ""} maxLength={200} placeholder="Help text (optional)" onChange={(e) => onChange({ help: e.target.value || undefined })} className="h-8 text-xs" />
      </div>
      {q.type === "choice" && (
        <div className={cn("pl-8")}>
          <p className="mb-1 text-[11px] text-muted">Options</p>
          <ChipList items={q.options ?? []} onChange={(options) => onChange({ options })} placeholder="Add an option" />
        </div>
      )}
    </div>
  );
}
