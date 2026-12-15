import { describe, expect, it } from 'vitest';

import type { TableData } from '@/api/types';

import { fileSlug, tableToCsv } from './export';

const table: TableData = {
  columns: [
    { name: 'region', type: 'text', role: 'dimension', unit: 'text', label: 'Région', free_text: false },
    { name: 'revenus_frais', type: 'numeric', role: 'measure', unit: 'xof', label: 'Revenus de frais', free_text: false },
    { name: 'taux_echec', type: 'numeric', role: 'measure', unit: 'ratio', label: 'Taux d’échec', free_text: false },
  ],
  rows: [
    ['Dakar', 1234.5, 0.104],
    ['=HYPERLINK("x")', null, 0.05],
    ['Saint-Louis; Nord', 10, 0],
  ],
};

describe('tableToCsv', () => {
  const lines = tableToCsv(table).replace('﻿', '').trim().split('\r\n');

  it('commence par un BOM et met les unités dans les en-têtes', () => {
    expect(tableToCsv(table).startsWith('﻿')).toBe(true);
    expect(lines[0]).toBe('Région;Revenus de frais (FCFA);Taux d’échec (%)');
  });

  it('écrit les nombres avec une virgule décimale et les taux en pourcentage', () => {
    expect(lines[1]).toBe('Dakar;1234,5;10,4');
  });

  it('neutralise les formules et laisse vide une valeur absente', () => {
    expect(lines[2]).toBe(`"'=HYPERLINK(""x"")";;5`);
  });

  it('met entre guillemets une valeur qui contient le séparateur', () => {
    expect(lines[3]).toBe('"Saint-Louis; Nord";10;0');
  });
});

describe('fileSlug', () => {
  it('produit un nom de fichier sans accents ni espaces', () => {
    expect(fileSlug('Quelles sont les performances de nos services ?')).toBe('quelles-sont-les-performances-de-nos-services');
    expect(fileSlug('???')).toBe('export');
  });
});
