/**
 * Grille de volets graphiques (bilan d'une réponse, tableau de bord) : titre, période, graphique choisi
 * par le serveur et téléchargement des données en CSV.
 */
import { useId } from 'react';

import type { Panel } from '@/api/types';
import { downloadCsv } from '@/shared/export/export';
import { Button } from '@/shared/ui';

import { ResultChart } from './ResultChart';

import './charts.css';

function PanelCard({ panel, showPeriod }: { panel: Panel; showPeriod: boolean }) {
  const titleId = useId();
  return (
    <section className="ch-panel" aria-labelledby={titleId}>
      <header className="ch-panel-head">
        <h3 id={titleId}>{panel.title}</h3>
        {showPeriod && panel.period?.label ? <p>{panel.period.label}</p> : null}
        {panel.certified === false ? <p>Calcul ad hoc</p> : null}
      </header>
      <ResultChart message={panel} />
      {panel.table?.rows.length ? (
        <Button
          variant="ghost"
          size="sm"
          icon="download"
          onClick={() => downloadCsv(panel.title, panel.table!)}
          aria-label={`Télécharger les données de « ${panel.title} » en CSV`}
        >
          Données CSV
        </Button>
      ) : null}
    </section>
  );
}

interface ChartPanelsProps {
  panels: Panel[];
  label: string;
  /** La période de chaque volet (masquée quand la page l'affiche déjà). */
  showPeriod?: boolean;
}

export function ChartPanels({ panels, label, showPeriod = true }: ChartPanelsProps) {
  return (
    <div className="ch-board" role="group" aria-label={label}>
      {panels.map((p, i) => (
        <PanelCard key={`${i}-${p.title}`} panel={p} showPeriod={showPeriod} />
      ))}
    </div>
  );
}
