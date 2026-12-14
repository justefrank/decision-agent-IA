/** Un rapport enregistré : la réponse figée, en lecture seule, avec ses exports PDF et CSV. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';

// Même rendu que dans la conversation (une seule source pour l'affichage d'une réponse).
import { AnswerReceipt } from '@/features/conversation/AnswerReceipt';
import { normalize } from '@/features/conversation/copy';
import '@/features/conversation/conversation.css';
import { fmtDateTime } from '@/shared/format';
import { Button, ErrorState, PageHead, Skeleton, announce } from '@/shared/ui';

import { DeleteReportDialog } from './DeleteReportDialog';
import { deleteReport, getReport, reportKey, reportsKey } from './reportsApi';

import './reports.css';

export function ReportViewPage() {
  const { reportId = '' } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: reportKey(reportId), queryFn: () => getReport(reportId), enabled: Boolean(reportId) });
  const [confirm, setConfirm] = useState(false);
  const del = useMutation({
    mutationFn: () => deleteReport(reportId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: reportsKey });
      qc.removeQueries({ queryKey: reportKey(reportId) });
      announce('Rapport supprimé.');
      void navigate('/rapports');
    },
  });

  if (q.isPending) {
    return (
      <div className="rp" aria-busy="true">
        <Skeleton height={48} />
        <Skeleton height={320} />
      </div>
    );
  }
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const r = q.data;
  return (
    <div className="rp">
      <PageHead
        title={r.title}
        description={`Rapport enregistré le ${fmtDateTime(r.created_at)}. Les chiffres sont ceux validés à cette date.`}
        actions={
          <>
            <Link className="rp-back" to="/rapports">
              Tous les rapports
            </Link>
            <Button variant="secondary" size="sm" icon="trash" onClick={() => setConfirm(true)}>
              Supprimer
            </Button>
          </>
        }
      />
      <AnswerReceipt message={normalize(r.message)} question={r.question} />
      <DeleteReportDialog
        title={confirm ? r.title : null}
        pending={del.isPending}
        failed={del.isError}
        onCancel={() => {
          setConfirm(false);
          del.reset();
        }}
        onConfirm={() => del.mutate()}
      />
    </div>
  );
}
