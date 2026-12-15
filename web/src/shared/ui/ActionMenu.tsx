/**
 * Menu d'actions (enveloppe de Radix DropdownMenu) : un bouton qui ouvre une courte liste d'actions.
 * Clavier : Entrée ou flèche bas ouvre, flèches pour parcourir, Échap ferme et rend le focus au bouton.
 */
import * as RMenu from '@radix-ui/react-dropdown-menu';

import { Button } from './index';
import type { IconName } from './Icon';

export interface ActionMenuItem {
  label: string;
  onSelect: () => void;
}

interface ActionMenuProps {
  label: string;
  icon?: IconName;
  items: ActionMenuItem[];
}

export function ActionMenu({ label, icon, items }: ActionMenuProps) {
  return (
    <RMenu.Root modal={false}>
      <RMenu.Trigger asChild>
        <Button variant="ghost" size="sm" icon={icon}>
          {label}
        </Button>
      </RMenu.Trigger>
      <RMenu.Portal>
        <RMenu.Content className="ui-menu" align="start" sideOffset={4}>
          {items.map((it) => (
            <RMenu.Item key={it.label} className="ui-menu-item" onSelect={it.onSelect}>
              {it.label}
            </RMenu.Item>
          ))}
        </RMenu.Content>
      </RMenu.Portal>
    </RMenu.Root>
  );
}
