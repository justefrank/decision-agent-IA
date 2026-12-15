/** Graphiques du tableau de bord : évolution des six KPI sur douze mois, puis comparaison des régions. */
import type { Panel } from '@/api/types';
import { ChartPanels } from '@/shared/charts';

interface DashboardChartsProps {
  charts: Panel[];
  region: string | null;
}

export function DashboardCharts({ charts, region }: DashboardChartsProps) {
  const trend = charts.filter((c) => c.chart?.type === 'line');
  const regions = charts.filter((c) => c.chart?.type !== 'line');
  const span = trend[0]?.period?.label;
  return (
    <>
      {trend.length ? (
        <section className="dash-charts" aria-labelledby="evolution-titre">
          <header className="dash-sec-head">
            <h2 id="evolution-titre">Évolution sur douze mois</h2>
            <p>
              {region ?? 'Toutes les régions'}
              {span ? `, ${span}` : ''}. Un graphique par indicateur, mois par mois.
            </p>
          </header>
          <ChartPanels panels={trend} label="Évolution des indicateurs" showPeriod={false} />
        </section>
      ) : null}
      {regions.length ? (
        <section className="dash-charts" aria-labelledby="regions-titre">
          <header className="dash-sec-head">
            <h2 id="regions-titre">Comparaison des régions</h2>
            <p>Sur la période du relevé, de la plus forte à la plus faible.</p>
          </header>
          <ChartPanels panels={regions} label="Comparaison des régions" showPeriod={false} />
        </section>
      ) : null}
    </>
  );
}
