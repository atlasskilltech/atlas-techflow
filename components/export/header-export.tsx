"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import type { WorkspaceConfig } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/misc";
import { useToast } from "@/components/ui/toast";
import { useWorkspace } from "@/components/providers/workspace-store";
import { downloadWorkspaceExcel } from "@/lib/export/excel";

export function HeaderExport({ config }: { config: WorkspaceConfig }) {
  const { state } = useWorkspace();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const onClick = async () => {
    setBusy(true);
    try {
      await downloadWorkspaceExcel(config, state);
      toast.success("Excel file downloaded.");
    } catch {
      toast.error("Could not generate the Excel file.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button variant="secondary" size="sm" onClick={onClick} disabled={busy} className="hidden sm:inline-flex">
      {busy ? <Spinner /> : <Download className="h-4 w-4" />}
      <span className="hidden md:inline">Download Excel</span>
    </Button>
  );
}
