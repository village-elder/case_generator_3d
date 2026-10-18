/**
 * src/ui/icons.ts — лінійні іконки 24×24 з макета (stroke = currentColor).
 */
const svg = (body: string, size = 18, sw = 1.75) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const icons = {
  magnet: (s = 20) => svg('<path d="M6 3v8a6 6 0 0 0 12 0V3h-4v8a2 2 0 0 1-4 0V3z"/><path d="M6 7h4M14 7h4"/>', s),
  handle: (s = 20) => svg('<path d="M6 17v-6a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v6"/><path d="M3 17h18"/>', s),
  screw: (s = 20) => svg('<path d="M8 4h8l-1 4H9z"/><path d="M12 8v12M10 11l4 1.5M10 14l4 1.5M10 17l4 1.5"/>', s),
  floorMounts: (s = 20) => svg('<path d="M4 4v13h16V4"/><path d="M7 15h4l-1 2H8zM13 15h4l-1 2h-2z"/><path d="M9 17v4M15 17v4"/>', s),
  standoffs: (s = 20) => svg('<path d="M3 20h18"/><path d="M7 20v-7h4v7M13 20v-7h4v7"/><path d="M9 13V9M15 13V9"/><path d="M5 9h14"/>', s),
  handHoles: (s = 20) => svg('<rect x="3" y="5" width="18" height="14" rx="2"/><rect x="7" y="8" width="10" height="4" rx="2"/>', s),
  sideHandles: (s = 20) => svg('<rect x="7" y="6" width="10" height="13" rx="1.5"/><path d="M7 10H3.5v5H7M17 10h3.5v5H17"/>', s),
  cutout: (s = 20) => svg('<path d="M3 5h5v5a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2V5h5v14H3z"/>', s),
  perforation: (s = 20) =>
    svg('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.3"/><circle cx="12" cy="9" r="1.3"/><circle cx="16" cy="9" r="1.3"/><circle cx="8" cy="14" r="1.3"/><circle cx="12" cy="14" r="1.3"/><circle cx="16" cy="14" r="1.3"/>', s),
  latch: (s = 20) => svg('<rect x="4" y="10" width="16" height="10" rx="2"/><path d="M4 10V7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3"/><rect x="10" y="8" width="4" height="7" rx="1"/>', s),
  trash: (s = 16) => svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', s),
  chevron: (s = 16) => svg('<path d="M6 9l6 6 6-6"/>', s),
  chevronRight: (s = 16) => svg('<path d="M9 6l6 6-6 6"/>', s),
  plus: (s = 16) => svg('<path d="M12 5v14M5 12h14"/>', s),
  /** Вкладки панелі (артборд 03c). */
  tab: {
    base: () => svg('<path d="M4 7l8-4 8 4v10l-8 4-8-4z"/><path d="M4 7l8 4 8-4M12 11v10"/>', 22),
    lid: () => svg('<rect x="4" y="10" width="16" height="10" rx="2"/><rect x="3" y="6" width="18" height="4" rx="1"/>', 22),
    part: () => svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M3 12h18"/>', 22),
    mount: () => svg('<path d="M4 4v13h16V4"/><path d="M7 15h4l-1 2H8zM13 15h4l-1 2h-2z"/><path d="M9 17v4M15 17v4"/>', 22),
    bom: () => svg('<path d="M9 4h6v3H9z"/><path d="M9 5.5H6a1 1 0 0 0-1 1V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6.5a1 1 0 0 0-1-1h-3"/><path d="M8.5 11.5l1.5 1.5 2.5-2.5M14 12h2.5M8.5 16.5l1.5 1.5 2.5-2.5M14 17h2.5"/>', 22),
    hnd: () => svg('<path d="M6 17v-6a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v6"/><path d="M3 17h18"/>', 22),
    more: () => svg('<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>', 22),
  },
  tray: (s = 20) => svg('<path d="M3 10h18v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10v8M3 20h18" stroke-dasharray="2 2"/>', s),
  grid: (s = 18) => svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M3 12h18"/>', s),
  warn: () => svg('<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/>'),
  info: () => svg('<circle cx="12" cy="12" r="8"/><path d="M12 11v5M12 8v.5"/>'),
  check: (s = 14, sw = 2.5) => svg('<path d="M5 12l5 5 9-10"/>', s, sw),
  cross: (s = 12, sw = 3) => svg('<path d="M7 7l10 10M17 7L7 17"/>', s, sw),
  eye: () => svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  eyeOff: () =>
    svg('<path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'),
  explode: () => svg('<rect x="5" y="3" width="14" height="4" rx="1"/><rect x="5" y="10" width="14" height="4" rx="1"/><rect x="5" y="17" width="14" height="4" rx="1"/>'),
  lift: () => svg('<path d="M4 8h16v3H4zM5 15h14v5H5z"/><path d="M12 2v3M10 4l2-2 2 2"/>'),
  reset: () => svg('<path d="M4 12a8 8 0 1 0 2.5-5.8"/><path d="M4 4v5h5"/>'),
  lid: {
    overlap: () => svg('<rect x="4" y="10" width="16" height="10" rx="2"/><rect x="3" y="6" width="18" height="4" rx="1"/>', 22),
    hingePrinted: () => svg('<rect x="4" y="11" width="16" height="9" rx="2"/><path d="M18 10L5 4.5"/><circle cx="19.5" cy="10.5" r="1.5"/>', 22),
    hingeBolt: () => svg('<rect x="4" y="11" width="16" height="9" rx="2"/><path d="M17.5 9.5L5 4"/><circle cx="19" cy="10" r="2.2"/><path d="M19 7v6"/>', 22),
    sliding: () => svg('<rect x="3" y="11" width="15" height="9" rx="2"/><path d="M7 8h14"/><path d="M18 5l3 3-3 3"/>', 22),
    slideCap: () => svg('<rect x="3" y="13" width="15" height="7" rx="2"/><path d="M5 13v-3h13v3"/><path d="M15 6h6M18 3l3 3-3 3"/>', 22),
    none: () => svg('<rect x="4" y="13" width="16" height="7" rx="1.5"/><rect x="4" y="4" width="16" height="7" rx="1.5"/><path d="M7 13v-2M17 13v-2"/>', 22),
  },
  download: () => svg('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>', 20, 2),
};
