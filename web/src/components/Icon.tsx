const paths: Record<string, string> = {
  map: 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15',
  bookmark: 'M6 3h12v18l-6-4-6 4z',
  plus: 'M12 5v14M5 12h14',
  chat: 'M4 4h16v12H8l-4 4z',
  user: 'M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4 21c1-4 4-6 8-6s7 2 8 6',
  gps: 'M12 6a6 6 0 1 1 0 12 6 6 0 0 1 0-12zM12 2v4M12 18v4M2 12h4M18 12h4',
  search: 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.5 15.5 21 21',
  close: 'M5 5l14 14M19 5L5 19',
  back: 'M15 5l-7 7 7 7',
  shield: 'M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6zM8 12l3 3 5-6',
  check: 'M5 12l5 5 9-11',
  layers: 'M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5',
  external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  pen: 'M4 20l4-1 11-11-3-3L5 16z',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  share: 'M12 3v12M7 8l5-5 5 5M5 13v7h14v-7',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
  hand: 'M8 13V6a1.5 1.5 0 0 1 3 0v6M11 11V4.5a1.5 1.5 0 0 1 3 0V11M14 11V6a1.5 1.5 0 0 1 3 0v8c0 4-2.5 7-6.5 7-3 0-4.5-1.5-6-4L3 14a1.5 1.5 0 0 1 2.5-1.5L8 15',
  area: 'M5 6l7-3 8 5-2 11-11 1zM5 6v0M12 3v0',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  offline: 'M2 8.5a15 15 0 0 1 20 0M5.5 12a10 10 0 0 1 13 0M9 15.5a5 5 0 0 1 6 0M12 19.5h.01M3 3l18 18',
  clock: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 7v5l3 2',
  photos: 'M3 5h18v14H3zM3 15l5-5 5 5 3-3 5 5',
  radius: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 12l6-4M12 12h.01',
  aerial: 'M3 4h18v16H3zM12 4v16M3 14l4-4 5 5',
  time: 'M3 12a9 9 0 1 0 3-6.7M3 4v4h4M12 7v5l3 2',
  sun: 'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z',
  neighbours: 'M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  percent: 'M19 5L5 19M7 4.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM17 14.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z',
  house: 'M3 11l9-8 9 8M5.5 9v12h13V9M10 21v-6h4v6',
  guide: 'M5 3h11l3 3v15H5zM9 9h6M9 13h6M9 17h4',
  full: 'M4 3h16v18H4zM8 12l3 3 5-6',
  swap: 'M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4',
  weather: 'M12.5 5.5a4.5 4.5 0 0 1 6.4 6.3M15 1.5v1M21.5 8h1M20.2 2.8l-.7.7M9.8 2.8l.7.7M6.5 20.5a4 4 0 0 1-.3-8 5.5 5.5 0 0 1 10.5 1.2 3.5 3.5 0 0 1-.4 6.8z',
  fire: 'M12 21a6.5 6.5 0 0 0 6.5-6.5c0-4.5-4-6-4.5-11.500-3.500 2-5 5-4.500 8-1.200-.5-1.800-1.500-2-2.500-1.300 1.500-2 3.500-2 6A6.500 6.500 0 0 0 12 21z',
  flood: 'M5 12l7-6 7 6M7.500 10.500V15M16.500 10.500V15M2 18c1.700 0 1.700 1.200 3.300 1.200S7 18 8.700 18s1.700 1.200 3.300 1.200S13.700 18 15.300 18s1.700 1.200 3.300 1.200S20.300 18 22 18',
  snow: 'M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5',
  camera: 'M4 7h4l2-3h4l2 3h4v12H4zM12 10a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z',
};

export function Icon({ name, size = 22, stroke = 'currentColor', width = 2.2 }: { name: keyof typeof paths | string; size?: number; stroke?: string; width?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}
