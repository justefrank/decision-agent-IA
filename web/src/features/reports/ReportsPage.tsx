/** Rapports enregistrés : bilans figés par leur auteur, à rouvrir, exporter (PDF, CSV) ou supprimer. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';

import { fmtDateTime } from '@/shared/format';
import { EmptyState, ErrorState, IconButton, PageHead, Skeleton, announce } from '@/shared/ui';

import { DeleteReportDialog } from './DeleteReportDialog';
import { deleteReport, listReports, reportsKey, type ReportSummary } from './reportsApi';

import './reports.css';

function counts(r: ReportSummary): string {
  const parts = [`${r.indicators} indicateur${r.indicators > 1 ? 's' : ''}`];
  if (r.recommendations) parts.push(`${r.recommendations} piste${r.recommendations > 1 ? 's' : ''} d’action`);
  return parts.join(' · ');
}

export function ReportsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: reportsKey, queryFn: listReports });
  const [target, setTarget] = useState<ReportSummary | null>(null);
  const del = useMutation({
    mutationFn: (id: string) => deleteReport(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: reportsKey });
      setTarget(null);
      announce('Rapport supprimé.');
    },
  });

  return (
    <div className="rp">
      <PageHead
        title="Rapports"
        description="Les réponses que vous avez enregistrées, figées telles que l’agent les a validées. Ouvrez-en une pour l’exporter en PDF ou en CSV."
      />
      {q.isPending ? (
        <div aria-busy="true" className="rp-list">
          <Skeleton height={88} />
          <Skeleton height={88} />
        </div>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.data.length === 0 ? (
        <EmptyState title="Aucun rapport pour l’instant">
          Dans <Link to="/questions">Questions</Link>, posez une question puis cliquez sur « Enregistrer comme rapport » sous la réponse.
        </EmptyState>
      ) : (
        <ul className="rp-list" aria-label="Rapports enregistrés">
          {q.data.map((r) => (
            <li key={r.id} className="rp-item">
              <Link to={`/rapports/${r.id}`} className="rp-link">
                <span className="rp-title">{r.title}</span>
                <span className="rp-meta">
                  {r.period_label ? <span>{r.period_label}</span> : null}
                  <span>{counts(r)}</span>
                  <span className="num">Enregistré le {fmtDateTime(r.created_at)}</span>
                </span>
              </Link>
              <IconButton icon="trash" label={`Supprimer le rapport « ${r.title} »`} onClick={() => setTarget(r)} />
            </li>
          ))}
        </ul>
      )}
      <DeleteReportDialog
        title={target?.title ?? null}
        pending={del.isPending}
        failed={del.isError}
        onCancel={() => {
          setTarget(null);
          del.reset();
        }}
        onConfirm={() => target && del.mutate(target.id)}
      />
    </div>
  );
}
