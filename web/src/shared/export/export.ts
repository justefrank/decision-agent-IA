/**
 * Exports côté navigateur : CSV lisible par Excel en français (séparateur « ; », virgule décimale, BOM
 * UTF-8, cellules protégées contre l'injection de formules) et impression d'un seul élément en PDF.
 */
import type { ColumnInfo, TableData } from '@/api/types';

type Cell = unknown;

const UNIT_SUFFIX: Partial<Record<string, string>> = { xof: ' (FCFA)', ratio: ' (%)', pct: ' (%)', pp: ' (pts)' };

/** Une cellule commençant par = + - @ (ou tabulation, retour) serait exécutée comme formule par un tableur. */
function safe(text: string): string {
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

function quote(text: string): string {
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function cellText(v: Cell, col: ColumnInfo): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') {
    const n = col.unit === 'ratio' ? v * 100 : v;
    return String(Number(n.toFixed(6))).replace('.', ',');
  }
  return quote(safe(String(v)));
}

export function tableToCsv(table: TableData): string {
  const head = table.columns.map((c) => quote(safe(`${c.label ?? c.name}${UNIT_SUFFIX[c.unit ?? ''] ?? ''}`)));
  const body = table.rows.map((r) => table.columns.map((c, i) => cellText(r[i], c)).join(';'));
  return `\uFEFF${[head.join(';'), ...body].join('\r\n')}\r\n`;
}

/** Nom de fichier sûr : minuscules sans accents, tirets, 60 caractères au plus. */
export function fileSlug(title: string): string {
  const s = title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return s || 'export';
}

export function downloadText(filename: string, text: string, type = 'text/csv;charset=utf-8'): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadCsv(title: string, table: TableData): void {
  downloadText(`${fileSlug(title)}.csv`, tableToCsv(table));
}

/**
 * Imprime un seul élément (« Enregistrer au format PDF » dans la boîte d'impression du navigateur) : une
 * copie statique est placée dans un conteneur d'impression et l'application est masquée le temps de
 * l'impression (aucune page blanche due au reste de la page).
 */
export function printElement(el: HTMLElement): void {
  const root = document.documentElement;
  const holder = document.createElement('div');
  holder.id = 'print-root';
  holder.append(el.cloneNode(true));
  document.body.append(holder);
  root.setAttribute('data-printing', '');
  const cleanup = () => {
    holder.remove();
    root.removeAttribute('data-printing');
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
}
