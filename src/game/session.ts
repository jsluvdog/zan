import type { Headgear } from './view/SamuraiRig';

/**
 * What the player chose on the way in: the mode, and who fights with what.
 * The menus write it; the duel reads it.
 *
 * Room left for what comes later:
 *  - single  → a story campaign: `stage` says which chapter the duel is (only 0 exists now).
 *  - versus  → remote play: `link` says where the second player's input comes from.
 *              Every fighter is driven through the `Controls` interface, so a remote
 *              player is one more implementation of it, fed by the network.
 */
export type Mode = 'single' | 'versus';
export type Link = 'local' | 'remote';

export interface Samurai {
  id: string;
  name: string;
  blurb: string;
  headgear: Headgear;
  /** Worn instead when both players pick this samurai, so they can be told apart. */
  rivalHeadgear: Headgear;
}

export interface Sword {
  id: string;
  name: string;
  blurb: string;
}

/** Everyone who can be picked. Only one for now. */
export const SAMURAI: readonly Samurai[] = [
  { id: 'ronin', name: '浪人', blurb: '無主之劍，一刀定生死', headgear: 'headband', rivalHeadgear: 'kasa' },
];

/** Every blade that can be picked. Only one for now. */
export const SWORDS: readonly Sword[] = [{ id: 'uchigatana', name: '打刀', blurb: '二尺三寸，攻守兼備' }];

export interface Loadout {
  samurai: number;
  sword: number;
}

export const session = {
  mode: 'single' as Mode,
  link: 'local' as Link,
  stage: 0,
  /** Player one, player two. */
  loadouts: [
    { samurai: 0, sword: 0 },
    { samurai: 0, sword: 0 },
  ] as [Loadout, Loadout],
};

/** What player `index` wears on their head in the duel. */
export function headgearFor(index: 0 | 1): Headgear {
  const mine = SAMURAI[session.loadouts[index].samurai];
  const sameAsFirst = index === 1 && session.loadouts[1].samurai === session.loadouts[0].samurai;
  return sameAsFirst ? mine.rivalHeadgear : mine.headgear;
}
