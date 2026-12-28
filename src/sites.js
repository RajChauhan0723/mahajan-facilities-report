// Shared site definitions for Mahajan Facilities Daily Cleaning Report

export const SITES_CONFIG = [
  {
    id: 'shantigram-gurukul',
    name: 'Shantigram Gurukul',
    slug: 'Shantigram_Gurukul',
    subtitle: '12 Floors • General & Washroom',
    unitLabel: 'Floor',
    unitLabelPlural: 'Floors',
    coverageLabel: 'Ground Floor to 11th Floor (12 Levels)',
    mode: 'split', // Two sections per floor: General Cleaning & Washroom Cleaning
    maxPhotosPerSection: 20,
    maxPhotosPerFloor: 40,
    floors: [
      { id: 'ground', name: 'Ground Floor' },
      { id: '1st', name: '1st Floor' },
      { id: '2nd', name: '2nd Floor' },
      { id: '3rd', name: '3rd Floor' },
      { id: '4th', name: '4th Floor' },
      { id: '5th', name: '5th Floor' },
      { id: '6th', name: '6th Floor' },
      { id: '7th', name: '7th Floor' },
      { id: '8th', name: '8th Floor' },
      { id: '9th', name: '9th Floor' },
      { id: '10th', name: '10th Floor' },
      { id: '11th', name: '11th Floor' }
    ]
  },
  {
    id: 'ratnanjali-solitaire',
    name: 'Ratnanjali Solitaire',
    slug: 'Ratnanjali_Solitaire',
    subtitle: '13 Floors • Single Photo Section',
    unitLabel: 'Floor',
    unitLabelPlural: 'Floors',
    coverageLabel: 'Ground Floor to 12th Floor (13 Levels)',
    mode: 'single', // Single direct photo section per floor (no split)
    maxPhotosPerSection: 40,
    maxPhotosPerFloor: 40,
    floors: [
      { id: 'ground', name: 'Ground Floor' },
      { id: '1st', name: '1st Floor' },
      { id: '2nd', name: '2nd Floor' },
      { id: '3rd', name: '3rd Floor' },
      { id: '4th', name: '4th Floor' },
      { id: '5th', name: '5th Floor' },
      { id: '6th', name: '6th Floor' },
      { id: '7th', name: '7th Floor' },
      { id: '8th', name: '8th Floor' },
      { id: '9th', name: '9th Floor' },
      { id: '10th', name: '10th Floor' },
      { id: '11th', name: '11th Floor' },
      { id: '12th', name: '12th Floor' }
    ]
  },
  {
    id: 'aristo-akalpya',
    name: 'Aristo Akalpya',
    slug: 'Aristo_Akalpya',
    subtitle: '11 Areas • Up to 100 Photos',
    unitLabel: 'Area',
    unitLabelPlural: 'Areas',
    coverageLabel: 'Block A (4), Block B (4) & Extra Areas (3) — 11 Areas',
    mode: 'single', // Single direct photo section per area (max 100 photos each)
    maxPhotosPerSection: 100,
    maxPhotosPerFloor: 100,
    floors: [
      // Block A
      { id: 'ground-block-a', name: 'Ground Floor Block A', group: 'Block A' },
      { id: 'lobby-block-a', name: 'Lobby Block A', group: 'Block A' },
      { id: 'lift-block-a', name: 'Lift Block A', group: 'Block A' },
      { id: 'basement-foyer-block-a', name: 'Basement Foyer Block A', group: 'Block A' },
      // Block B
      { id: 'ground-block-b', name: 'Ground Floor Block B', group: 'Block B' },
      { id: 'lobby-block-b', name: 'Lobby Block B', group: 'Block B' },
      { id: 'lift-block-b', name: 'Lift Block B', group: 'Block B' },
      { id: 'basement-foyer-block-b', name: 'Basement Foyer Block B', group: 'Block B' },
      // Extra Areas
      { id: 'outside-area', name: 'Outside Area', group: 'Extra Area' },
      { id: 'gym', name: 'Gym', group: 'Extra Area' },
      { id: 'amenities', name: 'Amenities', group: 'Extra Area' }
    ]
  }
];

export const DEFAULT_SITE_ID = SITES_CONFIG[0].id;

export function getSiteById(siteId) {
  return SITES_CONFIG.find((s) => s.id === siteId) || SITES_CONFIG[0];
}

export function createEmptyFloors(site) {
  return site.floors.map((f) => {
    const base = { id: f.id, name: f.name };
    if (f.group) base.group = f.group;
    if (site.mode === 'single') {
      return { ...base, photos: [] };
    }
    return { ...base, generalPhotos: [], washroomPhotos: [] };
  });
}

export function reconcileFloorsForSite(site, savedFloors) {
  if (!Array.isArray(savedFloors)) return null;
  return site.floors.map((cfg) => {
    const found = savedFloors.find((f) => f.id === cfg.id);
    const base = { id: cfg.id, name: cfg.name };
    if (cfg.group) base.group = cfg.group;
    if (site.mode === 'single') {
      return {
        ...base,
        photos: Array.isArray(found?.photos) ? found.photos : []
      };
    }
    return {
      ...base,
      generalPhotos: Array.isArray(found?.generalPhotos) ? found.generalPhotos : [],
      washroomPhotos: Array.isArray(found?.washroomPhotos) ? found.washroomPhotos : []
    };
  });
}
