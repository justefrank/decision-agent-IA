/**
 * Une réponse est un reçu : chiffre clé souligné de jaune, phrase, graphique choisi par le code, chaîne de
 * preuve en lignes de ticket, mentions, sceau (certifié / ad hoc) et actions. Le SQL n'apparaît que s'il est
 * présent dans le message (le serveur le retire pour le décideur).
 */
import { useId, useRef, useState } from 'react';
import { Link } from 'react-router';

import { fmtDate } from '@/shared/format';
import { ChartPanels, ResultChart } from '@/shared/charts';
import { downloadCsv, printElement } from '@/shared/export/export';
import { ActionMenu, type ActionMenuItem } from '@/shared/ui/ActionMenu';
import { Button, Icon, announce } from '@/shared/ui';

import { caveatSentences, copyText, EVIDENCE_LABEL, type Message } from './copy';
import type { FeedbackInput } from './conversationApi';
import { ChevronGlyph, CopyGlyph } from './glyphs';
import { KpiTiles, Recommendations, ReportOrigin, Synthesis } from './ReportBoard';
import { ReportDialog } from './ReportDialog';

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function useCopied() {
  const [copied, setCopied] = useState(false);
  const copy = async (text: string, what: string) => {
    const ok = await copyToClipboard(text);
    announce(ok ? `${what} copié.` : 'Copie impossible : sélectionnez le texte à la main.');
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };
  return { copied, copy };
}

function SqlPanel({ sql, tables }: { sql: string[]; tables: string[] }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const { copied, copy } = useCopied();
  return (
    <div className="cv-sql">
      <button type="button" className="cv-sql-toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        <ChevronGlyph />
        Voir le calcul
      </button>
      {open ? (
        <div id={id} className="cv-sql-body">
          {sql.map((q, i) => (
            <div key={i} className="cv-sql-block">
              {/* Bloc défilant horizontalement : focalisable pour être lisible au clavier (WCAG 2.1.1). */}
              {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
              <pre className="ui-code" tabIndex={0} aria-label={sql.length > 1 ? `Requête SQL ${i + 1}` : 'Requête SQL'}>
                <code>{q}</code>
              </pre>
            </div>
          ))}
          <div className="cv-sql-foot">
            {tables.length ? (
              <p>
                Tables utilisées : <b>{tables.join(', ')}</b>
              </p>
            ) : (
              <span />
            )}
            <Button variant="secondary" size="sm" onClick={() => void copy(sql.join('\n\n'), 'SQL')}>
              <CopyGlyph />
              {copied ? 'SQL copié' : 'Copier le SQL'}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Les actions de conversation sont optionnelles : sans elles (rapport enregistré), la réponse est en lecture seule. */
export function AnswerReceipt({
  message,
  question,
  onAsk,
  onReport,
  onSave,
  canAsk = false,
  showFollowUp = false,
}: {
  message: Message;
  question: string;
  onAsk?: (q: string) => void;
  onReport?: (f: FeedbackInput) => Promise<void>;
  /** Enregistre la réponse comme rapport ; renvoie l'identifiant du rapport créé. */
  onSave?: () => Promise<string>;
  canAsk?: boolean;
  showFollowUp?: boolean;
}) {
  const proofId = useId();
  const articleRef = useRef<HTMLElement>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reported, setReported] = useState(false);
  const [saved, setSaved] = useState<{ state: 'idle' | 'saving' | 'error' } | { state: 'done'; id: string }>({ state: 'idle' });
  const save = async () => {
    if (!onSave) return;
    setSaved({ state: 'saving' });
    try {
      const id = await onSave();
      setSaved({ state: 'done', id });
      announce('Rapport enregistré.');
    } catch {
      setSaved({ state: 'error' });
      announce('L’enregistrement du rapport n’a pas abouti.');
    }
  };
  const { copied, copy } = useCopied();
  const notes = caveatSentences(message.caveats);
  const empty = message.caveats.includes('resultat_vide') || (message.chart?.type !== 'kpi' && message.table !== null && message.table !== undefined && message.table.rows.length === 0);
  const period = message.period ? (message.period.label ?? `${fmtDate(message.period.start)} au ${fmtDate(message.period.end)}`) : null;
  const isReport = message.kpis.length > 0 || message.panels.length > 0;
  const figure = message.chart?.type === 'kpi' && !empty && !isReport ? message.facts.find((f) => f.rendered) : undefined;
  const sql = message.sql ?? [];
  const exportItems: ActionMenuItem[] = [
    { label: 'Exporter en PDF', onSelect: () => articleRef.current && printElement(articleRef.current) },
    ...(!isReport && message.table?.rows.length
      ? [{ label: 'Données en CSV', onSelect: () => downloadCsv(question, message.table!) }]
      : []),
  ];

  return (
    <article ref={articleRef} className="cv-receipt" aria-label="Réponse">
      <div className="cv-receipt-body">
        {/* Visible seulement à l'impression ; la question est déjà le titre de la section à l'écran. */}
        <div className="print-only cv-print-head" aria-hidden="true">
          <p>Flexia · Agent décisionnel · exporté le {new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short' }).format(new Date())}</p>
          <p className="cv-print-question">{question}</p>
        </div>
        {period || message.scope ? (
          <p className="cv-where">
            {period ? <span>{period}</span> : null}
            {message.scope ? <span>{message.scope}</span> : null}
          </p>
        ) : null}

        {isReport ? (
          <>
            {message.kpis.length ? <KpiTiles tiles={message.kpis} /> : null}
            {message.panels.length ? <ChartPanels panels={message.panels} label="Graphiques du bilan" /> : null}
            <Synthesis text={message.text} />
          </>
        ) : (
          <>
            {empty ? (
              <p className="cv-empty">
                Aucune donnée pour {period ?? 'cette période'}
                {message.scope ? `, ${message.scope}` : ''}.
              </p>
            ) : figure ? (
              <div className="cv-figure-block">
                <p className="cv-figure num">{figure.rendered}</p>
                <p className="cv-figure-label">{figure.label}</p>
              </div>
            ) : null}

            <p className="cv-text">{message.text}</p>

            {!empty ? (
              <div className="cv-chart">
                <ResultChart message={message} />
              </div>
            ) : null}
          </>
        )}

        {message.recommendations.length ? (
          <Recommendations items={message.recommendations} facts={message.facts} />
        ) : null}

        {notes.length ? (
          <ul className="cv-notes" aria-label="Mentions">
            {notes.map((n) => (
              <li key={n}>
                <Icon name="alert" size={16} />
                <span>{n}</span>
              </li>
            ))}
          </ul>
        ) : null}

        {!isReport && message.evidence.length ? (
          <section className="cv-proof" aria-labelledby={proofId}>
            <h3 id={proofId}>Origine du calcul</h3>
            <dl>
              {message.evidence.map((e, i) => (
                <div key={i} className="cv-proof-row">
                  <dt>{EVIDENCE_LABEL[e.kind]}</dt>
                  <dd>{e.label}</dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}

        <div className="cv-seal-row">
          {message.certified ? (
            <span className="cv-seal" data-kind="certified">
              <Icon name="shield" size={16} />
              Calcul certifié
            </span>
          ) : (
            <span className="cv-seal" data-kind="adhoc">
              <Icon name="flask" size={16} />
              Calcul ad hoc
            </span>
          )}
          <div className="cv-actions">
            {/* Libellés courts (une seule ligne d'actions) ; le nom accessible commence par le texte visible. */}
            <ActionMenu label="Exporter" icon="download" items={exportItems} />
            <Button variant="ghost" size="sm" aria-label={copied ? 'Réponse copiée' : 'Copier la réponse'} onClick={() => void copy(copyText(message), 'Réponse')}>
              <CopyGlyph />
              {copied ? 'Copiée' : 'Copier'}
            </Button>
            {onSave ? (
              saved.state === 'done' ? (
                <Link className="cv-reported" to={`/rapports/${saved.id}`}>
                  <Icon name="check" size={16} />
                  Rapport enregistré
                </Link>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  icon="book"
                  aria-label={saved.state === 'error' ? 'Réessayer l’enregistrement comme rapport' : 'Enregistrer comme rapport'}
                  disabled={saved.state === 'saving'}
                  onClick={() => void save()}
                >
                  {saved.state === 'error' ? 'Réessayer' : 'Enregistrer'}
                </Button>
              )
            ) : null}
            {!onReport ? null : reported ? (
              <span className="cv-reported" role="status">
                <Icon name="check" size={16} />
                Signalement envoyé
              </span>
            ) : (
              <Button variant="ghost" size="sm" icon="flag" aria-label="Signaler la réponse" onClick={() => setReportOpen(true)}>
                Signaler
              </Button>
            )}
          </div>
        </div>

        {isReport && message.evidence.length ? <ReportOrigin steps={message.evidence} /> : null}
        {sql.length ? <SqlPanel sql={sql} tables={message.tables} /> : null}
      </div>

      {showFollowUp && onAsk && message.follow_up.length ? (
        <div className="cv-followups" role="group" aria-label="Questions de suivi">
          {message.follow_up.map((q) => (
            <button key={q} type="button" className="cv-chip" disabled={!canAsk} onClick={() => onAsk(q)}>
              {q}
            </button>
          ))}
        </div>
      ) : null}

      {onReport ? (
        <ReportDialog
          open={reportOpen}
          onOpenChange={setReportOpen}
          onSubmit={async (f) => {
            await onReport(f);
            setReported(true);
            announce('Signalement envoyé. Merci.');
          }}
        />
      ) : null}
    </article>
  );
}
