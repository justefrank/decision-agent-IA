import { Button, Dialog, DialogClose } from '@/shared/ui';

interface DeleteReportDialogProps {
  title: string | null;
  pending: boolean;
  failed: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DeleteReportDialog({ title, pending, failed, onCancel, onConfirm }: DeleteReportDialogProps) {
  return (
    <Dialog
      open={title !== null}
      onOpenChange={(o) => {
        if (!o) onCancel();
      }}
      title="Supprimer ce rapport ?"
      description={`« ${title ?? ''} » sera supprimé. La conversation d’origine n’est pas touchée. Cette action est définitive.`}
    >
      {failed ? (
        <p className="ui-error" role="alert">
          La suppression n’a pas abouti. Réessayez.
        </p>
      ) : null}
      <div className="ui-dialog-actions">
        <DialogClose asChild>
          <Button variant="secondary">Annuler</Button>
        </DialogClose>
        <Button variant="danger" disabled={pending} onClick={onConfirm}>
          Supprimer
        </Button>
      </div>
    </Dialog>
  );
}
