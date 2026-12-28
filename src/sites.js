// Shared site definitions for Mahajan Facilities Daily Cleaning Report

export const SITES_CONFIG = [
  {
    id: 'shantigram-gurukul',
    name: 'Shantigram Gurukul',
    slug: 'Shantigram_Gurukul',
    subtitle: '12 Floors • General & Washroom',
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
  }
];

export const DEFAULT_SITE_ID = SITES_CONFIG[0].id;

export function getSiteById(siteId) {
  return SITES_CONFIG.find((s) => s.id === siteId) || SITES_CONFIG[0];
}

export function createEmptyFloors(site) {
  return site.floors.map((f) => {
    if (site.mode === 'single') {
      return { id: f.id, name: f.name, photos: [] };
    }
    return { id: f.id, name: f.name, generalPhotos: [], washroomPhotos: [] };
  });
}

export function reconcileFloorsForSite(site, savedFloors) {
  if (!Array.isArray(savedFloors)) return null;
  return site.floors.map((cfg) => {
    const found = savedFloors.find((f) => f.id === cfg.id);
    if (site.mode === 'single') {
      return {
        id: cfg.id,
        name: cfg.name,
        photos: Array.isArray(found?.photos) ? found.photos : []
      };
    }
    return {
      id: cfg.id,
      name: cfg.name,
      generalPhotos: Array.isArray(found?.generalPhotos) ? found.generalPhotos : [],
      washroomPhotos: Array.isArray(found?.washroomPhotos) ? found.washroomPhotos : []
    };
  });
}
