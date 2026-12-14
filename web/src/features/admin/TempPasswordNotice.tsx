import { useState } from 'react';

import { Button, announce } from '@/shared/ui';

interface TempPasswordNoticeProps {
  email: string;
  password: string;
  onDone: () => void;
}

/** Mot de passe temporaire affiché une seule fois : à transmettre par un canal sûr, changé à la connexion. */
export function TempPasswordNotice({ email, password, onDone }: TempPasswordNoticeProps) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      announce('Mot de passe copié.');
    } catch {
      announce('Copie impossible : sélectionnez le mot de passe à la main.');
    }
  };
  return (
    <div className="adm-temp-pw" role="status">
      <p>
        Mot de passe temporaire de <strong>{email}</strong>, affiché <strong>une seule fois</strong> :
      </p>
      <p className="adm-temp-pw-value">
        <code>{password}</code>
      </p>
      <p className="adm-note">
        Transmettez-le par un canal sûr (pas par le même courriel que l’adresse). Il devra être changé à la première
        connexion ; analystes et administrateurs enrôleront aussi leur application d’authentification.
      </p>
      <div className="ui-dialog-actions">
        <Button variant="secondary" icon="check" onClick={() => void copy()}>
          {copied ? 'Copié' : 'Copier le mot de passe'}
        </Button>
        <Button onClick={onDone}>J’ai transmis le mot de passe</Button>
      </div>
    </div>
  );
}
