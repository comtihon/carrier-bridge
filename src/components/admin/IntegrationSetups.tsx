"use client";

/**
 * What an integration ships, on its admin page. Generic over the integration.
 *
 * The wizard opens by itself while the backend suggests it (configured,
 * nothing set up, not skipped) and with the button at any time.
 */

import { useState } from "react";
import { Wand2 } from "lucide-react";
import { skipIntegrationSetups } from "@/lib/api";
import { useIntegrationSetups } from "@/hooks/useIntegrationSetups";
import { ErrorLine } from "./IntegrationSettingsParts";
import { IntegrationSetupWizard } from "./IntegrationSetupWizard";

export function IntegrationSetups({ integration, onApplied }: {
  integration: string;
  /** A setup was applied, at least in part: what else the page shows of the integration may be out of date. */
  onApplied?: () => void;
}) {
  const { view, error, reload } = useIntegrationSetups(integration);
  // null: nobody decided, so the backend's suggestion does.
  const [open, setOpen] = useState<boolean | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  if (error) return <ErrorLine error={error instanceof Error ? error.message : "Could not load the setups"} />;
  if (!view?.configured) return null;
  const shown = open ?? view.suggested;

  async function skip() {
    setFailed(null);
    try {
      await skipIntegrationSetups(integration, true);
      setOpen(false);
      await reload();
    } catch (err) {
      setFailed(err instanceof Error ? err.message : "Could not remember it");
    }
  }

  return (
    <section aria-label="Default agents and workflows" className="space-y-2">
      <div className="flex items-center gap-2">
        <Wand2 aria-hidden className="w-4 h-4 text-slate-200" />
        <h2 className="text-xs font-bold uppercase tracking-wide text-slate-400 flex-1">Default agents and workflows</h2>
        {!shown && (
          <button type="button" onClick={() => setOpen(true)}
            className="px-2.5 py-1 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-300 text-xs font-semibold">
            {view.setups.some((s) => s.installed && s.options?.length) ? "Set up or change workflows" : "Set up workflows"}
          </button>
        )}
      </div>
      {!shown && (
        <p className="text-[11px] text-slate-500">
          {view.setups.some((s) => s.installed)
            ? `Installed: ${view.setups.filter((s) => s.installed).map((s) => s.name).join(", ")}.`
            : `Nothing of what carrier ships for ${view.label} is installed.`}
        </p>
      )}
      {shown && (
        <IntegrationSetupWizard view={view} onClose={() => setOpen(false)} onSkip={() => void skip()}
          onApplied={() => { setOpen(true); void reload(); onApplied?.(); }} />
      )}
      <ErrorLine error={failed} />
    </section>
  );
}
