/** Historique (menu) : toutes vos conversations, à rouvrir ou supprimer. Même liste que la colonne de Questions. */
import { Link } from 'react-router';

import { PageHead } from '@/shared/ui';

import { History } from './History';

import './conversation.css';

export function HistoryPage() {
  return (
    <div className="cv-hist-page">
      <PageHead
        title="Historique"
        description="Vos conversations, de la plus récente à la plus ancienne. Ouvrez-en une pour relire les réponses ou poursuivre."
        actions={
          <Link className="ui-btn" data-variant="secondary" data-size="md" to="/questions">
            Nouvelle question
          </Link>
        }
      />
      <History heading={false} />
    </div>
  );
}
