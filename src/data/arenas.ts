import type { ArenaTheme } from '../engine/types';

/** Logical arena dimensions (9:16 portrait grid). */
export const WORLD_WIDTH = 18;
export const WORLD_HEIGHT = 32;

/**
 * Config-driven arena & tower themes.
 * To reskin the entire arena or drop in custom building sprites,
 * edit or add an ArenaTheme object below.
 */
export const ARENA_THEMES: ArenaTheme[] = [
  {
    id: 'default_courtyard',
    name: 'Sunny Courtyard',
    groundBase: '#7ed957',
    groundAlt: '#6ecb49',
    groundStripe: 'rgba(255, 255, 255, 0.08)',
    laneColor: '#f6dfa4',
    laneBorder: '#d8b46c',
    wallColor: '#8d99ae',
    wallTop: '#cbd5e1',
    wallOutline: '#1e293b',
    dividerStyle: 'river',
    dividerY: 16,
    dividerHeight: 2.2,
    dividerColor: '#38bdf8',
    dividerEdgeColor: '#c29b61',
    dividerHighlight: '#bae6fd',
    bridgeXs: [3.6, 14.4],
    bridgeWidth: 3.1,
    bridgeColor: '#b97a45',
    bridgePlankColor: '#9c6233',
    bridgeRailColor: '#f3d2a2',
    props: [
      { kind: 'bush', x: 0.9, y: 13.7, scale: 1.05, color: '#22c55e' },
      { kind: 'bush', x: 17.1, y: 13.7, scale: 1.0, color: '#16a34a' },
      { kind: 'bush', x: 0.9, y: 18.3, scale: 1.0, color: '#22c55e' },
      { kind: 'bush', x: 17.1, y: 18.3, scale: 1.05, color: '#16a34a' },
      { kind: 'bush', x: 9.0, y: 13.9, scale: 0.9, color: '#4ade80' },
      { kind: 'bush', x: 9.0, y: 18.1, scale: 0.9, color: '#4ade80' },
      { kind: 'flower', x: 6.4, y: 13.7, scale: 0.85, color: '#fde047' },
      { kind: 'flower', x: 11.6, y: 13.8, scale: 0.85, color: '#f472b6' },
      { kind: 'flower', x: 6.5, y: 18.3, scale: 0.85, color: '#fb923c' },
      { kind: 'flower', x: 11.5, y: 18.2, scale: 0.85, color: '#fde047' },
      { kind: 'cone', x: 1.2, y: 10.2, scale: 0.75, color: '#f97316' },
      { kind: 'cone', x: 16.8, y: 21.8, scale: 0.75, color: '#f97316' },
      { kind: 'bench', x: 9.0, y: 9.4, scale: 0.95, color: '#d97706' },
      { kind: 'bench', x: 9.0, y: 22.6, scale: 0.95, color: '#d97706' },
      { kind: 'banner', x: 1.1, y: 3.1, scale: 0.9, color: '#ef4444' },
      { kind: 'banner', x: 16.9, y: 3.1, scale: 0.9, color: '#ef4444' },
      { kind: 'banner', x: 1.1, y: 28.9, scale: 0.9, color: '#3b82f6' },
      { kind: 'banner', x: 16.9, y: 28.9, scale: 0.9, color: '#3b82f6' },
    ],
    towerPositions: {
      enemyKing: { x: 9.0, y: 3.0, radius: 1.65 },
      enemyLeft: { x: 3.6, y: 6.6, radius: 1.25 },
      enemyRight: { x: 14.4, y: 6.6, radius: 1.25 },
      playerKing: { x: 9.0, y: 29.0, radius: 1.65 },
      playerLeft: { x: 3.6, y: 25.4, radius: 1.25 },
      playerRight: { x: 14.4, y: 25.4, radius: 1.25 },
    },
    towerColors: {
      playerBase: '#2563eb',
      playerRoof: '#3b82f6',
      playerAccent: '#facc15',
      enemyBase: '#dc2626',
      enemyRoof: '#ef4444',
      enemyAccent: '#fde047',
      stoneLight: '#f1f5f9',
      stoneDark: '#94a3b8',
    },
    surroundings: {
      apronColor: '#3a7a30',
      borderPathColor: '#a8a29e',
      items: [
        // North outer treeline & stone pillars behind enemy King Tower
        { kind: 'pine', x: -2.2, y: -2.4, scale: 1.25, color: '#15803d' },
        { kind: 'tree', x: 1.2, y: -3.2, scale: 1.15, color: '#22c55e' },
        { kind: 'bush_cluster', x: 4.5, y: -2.2, scale: 1.1, color: '#16a34a' },
        { kind: 'pillar', x: 6.4, y: -2.6, scale: 1.0 },
        { kind: 'banner_post', x: 9.0, y: -2.9, scale: 1.1, color: '#ef4444' },
        { kind: 'pillar', x: 11.6, y: -2.6, scale: 1.0 },
        { kind: 'bush_cluster', x: 13.5, y: -2.2, scale: 1.1, color: '#16a34a' },
        { kind: 'tree', x: 16.8, y: -3.2, scale: 1.15, color: '#22c55e' },
        { kind: 'pine', x: 20.2, y: -2.4, scale: 1.25, color: '#15803d' },
        { kind: 'pine', x: 3.2, y: -5.4, scale: 1.35, color: '#166534' },
        { kind: 'tree', x: 8.2, y: -5.8, scale: 1.3, color: '#15803d' },
        { kind: 'pine', x: 14.8, y: -5.4, scale: 1.35, color: '#166534' },
        { kind: 'rock', x: 0.0, y: -1.8, scale: 0.9 },
        { kind: 'rock', x: 18.0, y: -1.8, scale: 0.9 },
        // West outer flank
        { kind: 'tree', x: -2.6, y: 3.5, scale: 1.15, color: '#22c55e' },
        { kind: 'bush_cluster', x: -2.1, y: 8.5, scale: 1.0, color: '#16a34a' },
        { kind: 'pine', x: -3.0, y: 12.2, scale: 1.2, color: '#15803d' },
        { kind: 'rock', x: -2.2, y: 14.4, scale: 0.85 },
        { kind: 'rock', x: -2.2, y: 17.6, scale: 0.85 },
        { kind: 'pine', x: -3.0, y: 20.0, scale: 1.2, color: '#15803d' },
        { kind: 'bush_cluster', x: -2.1, y: 24.5, scale: 1.0, color: '#16a34a' },
        { kind: 'tree', x: -2.6, y: 29.0, scale: 1.15, color: '#22c55e' },
        // East outer flank
        { kind: 'tree', x: 20.6, y: 3.5, scale: 1.15, color: '#22c55e' },
        { kind: 'bush_cluster', x: 20.1, y: 8.5, scale: 1.0, color: '#16a34a' },
        { kind: 'pine', x: 21.0, y: 12.2, scale: 1.2, color: '#15803d' },
        { kind: 'rock', x: 20.2, y: 14.4, scale: 0.85 },
        { kind: 'rock', x: 20.2, y: 17.6, scale: 0.85 },
        { kind: 'pine', x: 21.0, y: 20.0, scale: 1.2, color: '#15803d' },
        { kind: 'bush_cluster', x: 20.1, y: 24.5, scale: 1.0, color: '#16a34a' },
        { kind: 'tree', x: 20.6, y: 29.0, scale: 1.15, color: '#22c55e' },
        // South outer apron behind player King Tower
        { kind: 'bush_cluster', x: 2.0, y: 34.4, scale: 1.05, color: '#16a34a' },
        { kind: 'pillar', x: 6.4, y: 34.5, scale: 1.0 },
        { kind: 'banner_post', x: 9.0, y: 34.7, scale: 1.05, color: '#3b82f6' },
        { kind: 'pillar', x: 11.6, y: 34.5, scale: 1.0 },
        { kind: 'bush_cluster', x: 16.0, y: 34.4, scale: 1.05, color: '#16a34a' },
      ],
    },
    // Optional custom image sprite overrides:
    // towerSprites: {
    //   playerSideTower: '/arenas/player-side.png',
    //   enemySideTower: '/arenas/enemy-side.png',
    //   playerKingTower: '/arenas/player-king.png',
    //   enemyKingTower: '/arenas/enemy-king.png',
    // },
  },
];

export const DEFAULT_ARENA: ArenaTheme = ARENA_THEMES[0];
