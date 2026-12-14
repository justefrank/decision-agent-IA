/**
 * Réponse de type tableau de bord : un volet par indicateur calculé (graphique, tableau, origine), puis
 * les pistes d'action, chacune suivie des faits qui la fondent. Rien n'est calculé ici : le serveur a
 * choisi les graphiques et vérifié que chaque piste cite au moins un fait.
 */
import { useId } from 'react';

import type { Fact, Panel, Recommendation } from '@/api/types';
import { fmtByUnit } from '@/shared/format';
import { Icon } from '@/shared/ui';

import { EVIDENCE_LABEL } from './copy';
import { ReceiptChart } from './ReceiptChart';

function KpiFigures({ panel }: { panel: Panel }) {
  const cols = panel.table?.columns ?? [];
  const row = panel.table?.rows[0] ?? [];
  const measures = cols.map((c, i) => ({ c, v: row[i] })).filter(({ c }) => c.role === 'measure');
  if (!measures.length) return null;
  return (
    <dl className="cv-panel-kpis">
      {measures.map(({ c, v }) => (
        <div key={c.name}>
          <dt>{c.label ?? c.name}</dt>
          <dd className="num">{typeof v === 'number' ? fmtByUnit(v, c.unit ?? null) : '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

function PanelCard({ panel }: { panel: Panel }) {
  const titleId = useId();
  return (
    <section className="cv-panel" aria-labelledby={titleId}>
      <header className="cv-panel-head">
        <h3 id={titleId}>{panel.title}</h3>
        {panel.period?.label ? <p>{panel.period.label}</p> : null}
      </header>
      {panel.chart?.type === 'kpi' ? <KpiFigures panel={panel} /> : <ReceiptChart message={panel} />}
      {panel.evidence?.length ? (
        <p className="cv-panel-proof">
          {panel.evidence.map((e) => `${EVIDENCE_LABEL[e.kind]} : ${e.label}`).join(' · ')}
          {panel.certified ? null : ' · calcul ad hoc'}
        </p>
      ) : null}
    </section>
  );
}

export function PanelGrid({ panels }: { panels: Panel[] }) {
  return (
    <div className="cv-board" role="group" aria-label="Tableau de bord de la réponse">
      {panels.map((p, i) => (
        <PanelCard key={`${i}-${p.title}`} panel={p} />
      ))}
    </div>
  );
}

export function Recommendations({ items, facts }: { items: Recommendation[]; facts: Fact[] }) {
  const titleId = useId();
  const byId = new Map(facts.map((f) => [f.id, f]));
  return (
    <section className="cv-recos" aria-labelledby={titleId}>
      <h3 id={titleId}>
        <Icon name="flag" size={16} />
        Pistes d’action
      </h3>
      <ol>
        {items.map((r, i) => {
          const basis = r.sources.map((id) => byId.get(id)).filter((f): f is Fact => Boolean(f?.rendered));
          return (
            <li key={i}>
              <p>{r.text}</p>
              {basis.length ? (
                <p className="cv-reco-basis">
                  Fondée sur : {basis.map((f) => `${f.label} (${f.rendered})`).join(' ; ')}
                </p>
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
