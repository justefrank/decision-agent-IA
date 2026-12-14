/**
 * Réponse de type tableau de bord (bilan) : cartes indicateurs, graphiques, synthèse, pistes d'action et
 * origine des calculs. Rien n'est calculé ici : le serveur rend les valeurs et les évolutions, choisit les
 * graphiques et vérifie que chaque piste cite au moins un fait.
 */
import { useId, useState } from 'react';

import type { EvidenceStep, Fact, KpiTile, Panel, Recommendation } from '@/api/types';
import { downloadCsv } from '@/shared/export/export';
import { Button, Icon } from '@/shared/ui';

import { ChevronGlyph } from './glyphs';
import { ReceiptChart } from './ReceiptChart';

const TREND_ARROW = { hausse: '↑', baisse: '↓', stable: '→' } as const;
const TREND_WORD = { hausse: 'en hausse', baisse: 'en baisse', stable: 'stable' } as const;
const TONE_WORD = { favorable: 'évolution favorable', defavorable: 'évolution défavorable', neutre: '' } as const;

function Tile({ tile }: { tile: KpiTile }) {
  const tone = tile.tone ?? 'neutre';
  return (
    <li className="cv-tile" data-tone={tone}>
      <p className="cv-tile-label">{tile.label}</p>
      <p className="cv-tile-value num">{tile.value}</p>
      {tile.delta && tile.trend ? (
        <p className="cv-tile-delta">
          <span className="cv-tile-badge num" aria-label={`${TREND_WORD[tile.trend]} de ${tile.delta}${TONE_WORD[tone] ? `, ${TONE_WORD[tone]}` : ''}`}>
            <span aria-hidden="true">{TREND_ARROW[tile.trend]}</span> {tile.delta}
          </span>
          <span className="cv-tile-prev">avant : {tile.previous}</span>
        </p>
      ) : null}
    </li>
  );
}

export function KpiTiles({ tiles }: { tiles: KpiTile[] }) {
  return (
    <ul className="cv-tiles" aria-label="Indicateurs clés">
      {tiles.map((t) => (
        <Tile key={t.metric} tile={t} />
      ))}
    </ul>
  );
}

function PanelCard({ panel }: { panel: Panel }) {
  const titleId = useId();
  return (
    <section className="cv-panel" aria-labelledby={titleId}>
      <header className="cv-panel-head">
        <h3 id={titleId}>{panel.title}</h3>
        {panel.period?.label ? <p>{panel.period.label}</p> : null}
        {panel.certified === false ? <p>Calcul ad hoc</p> : null}
      </header>
      <ReceiptChart message={panel} />
      {panel.table?.rows.length ? (
        <Button variant="ghost" size="sm" icon="download" onClick={() => downloadCsv(panel.title, panel.table!)} aria-label={`Télécharger les données de « ${panel.title} » en CSV`}>
          Données CSV
        </Button>
      ) : null}
    </section>
  );
}

export function PanelGrid({ panels }: { panels: Panel[] }) {
  return (
    <div className="cv-board" role="group" aria-label="Graphiques du bilan">
      {panels.map((p, i) => (
        <PanelCard key={`${i}-${p.title}`} panel={p} />
      ))}
    </div>
  );
}

export function Synthesis({ text }: { text: string }) {
  const titleId = useId();
  return (
    <section className="cv-synthesis" aria-labelledby={titleId}>
      <h3 id={titleId}>Synthèse</h3>
      <p className="cv-text">{text}</p>
    </section>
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

/** Origine de chacun des calculs, repliée par défaut : un bilan en compte plusieurs. */
export function ReportOrigin({ steps }: { steps: EvidenceStep[] }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="cv-sql">
      <button type="button" className="cv-sql-toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        <ChevronGlyph />
        Origine des calculs
      </button>
      {/* Toujours rendue (masquée à l'écran tant qu'elle est repliée) : l'impression la montre. */}
      <ul id={id} className="cv-origin" hidden={!open}>
        {steps.map((s, i) => (
          <li key={i}>{s.label}</li>
        ))}
      </ul>
    </div>
  );
}
