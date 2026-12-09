"use client";

import { useMemo, useState } from "react";
import type { LogDef } from "@/lib/types";
import { mapCsvToRecords } from "@/lib/log/csv";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";

export function CsvImport({
  open,
  onClose,
  log,
  onImport,
}: {
  open: boolean;
  onClose: () => void;
  log: LogDef;
  onImport: (records: Record<string, string | number | null>[]) => void;
}) {
  const [text, setText] = useState("");
  const result = useMemo(() => (text.trim() ? mapCsvToRecords(text, log) : null), [text, log]);

  const headerLine = log.fields.map((f) => f.label).join(",");

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={`Import ${log.label}`}
      subtitle="Paste CSV with a header row. Columns are matched by name; unknown columns are ignored."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!result || result.records.length === 0}
            onClick={() => {
              if (result) {
                onImport(result.records);
                setText("");
              }
            }}
          >
            Import {result ? result.records.length : 0} row{result?.records.length === 1 ? "" : "s"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="rounded-lg bg-surface-2 p-3 text-xs text-muted">
          <p className="mb-1 font-medium text-foreground">Expected header:</p>
          <code className="block overflow-x-auto whitespace-nowrap">{headerLine}</code>
        </div>
        <Textarea
          rows={8}
          placeholder={`${headerLine}\n…paste your rows here…`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="font-mono text-xs"
        />
        {result && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge tone="green">{result.records.length} rows parsed</Badge>
            {result.matchedColumns.length > 0 && <Badge tone="primary">{result.matchedColumns.length} columns matched</Badge>}
            {result.unmatchedColumns.length > 0 && (
              <Badge tone="amber">Ignored: {result.unmatchedColumns.join(", ")}</Badge>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
