/**
 * Logo de Flexia (entreprise fictive) : un « F » dont les branches sont les barres d'un graphique, la plus
 * courte en jaune. Couleurs du design system (marine, bleu de marque, jaune signal).
 */
export function LogoMark({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <rect width="48" height="48" rx="12" fill="#2D5ECE" />
      <rect x="13" y="11" width="6" height="26" rx="3" fill="#FFFFFF" />
      <rect x="13" y="11" width="22" height="6" rx="3" fill="#FFFFFF" />
      <rect x="13" y="21" width="15" height="6" rx="3" fill="#FFC83D" />
    </svg>
  );
}

export function Logo({ subtitle = true }: { subtitle?: boolean }) {
  return (
    <span className="logo">
      <LogoMark />
      <span className="logo-text">
        <b>flexia</b>
        {subtitle ? <span>Agent décisionnel</span> : null}
      </span>
    </span>
  );
}
