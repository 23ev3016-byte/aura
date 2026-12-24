// ✏️ Saaf line icons (nav + player). Emoji har phone par alag dikhte hain, isliye yahan SVG.
const D = {
  home: "M3 11.2 12 4l9 7.2V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  expand: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  power: "M12 3v9M6.6 6.9a7.8 7.8 0 1 0 10.8 0",
  search: "M10.8 18a7.2 7.2 0 1 1 0-14.4 7.2 7.2 0 0 1 0 14.4zM16 16l5 5",
  aura: "M5 10v4M9 6v12M13 3v18M17 7v10M21 10v4",
  library: "M4 4v16M9 4v16M14 4.5l5.5 15",
  more: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  news: "M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M7.5 9h6M7.5 13h6",
  family: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.4-3.8 3-6 6.500-6s6.100 2.200 6.500 6M16 4.500a3.300 3.300 0 0 1 0 6.200M17.500 14.300c2.300.7 3.700 2.700 4 5.700",
  message: "M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-8l-5 4v-4H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM7.500 9.500h9M7.500 13h6",
  memory: "M12 20.500S3.500 15.600 3.500 9.500A4.500 4.500 0 0 1 12 7.400a4.500 4.500 0 0 1 8.500 2.100c0 6.100-8.500 11-8.500 11z",
  journey: "M4 19c4 0 4-6 8-6s4-7 8-7M17 3l3.500 3L17 9",
  games: "M12 3l2.500 6.200L21 10l-5 4.300L17.500 21 12 17.400 6.500 21 8 14.300 3 10l6.500-.8z",
  camera: "M4 7.500h3.500L9 5h6l1.500 2.500H20a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.500a1 1 0 0 1 1-1zM12 16.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7z",
  party: "M4 20 9 8l7 7zM14 6c0-2 1.500-3 3-3M18 10c1.500-1 3-.5 3 1M19 5.500h.01M12 3.500h.01",
  moon: "M20 14.500A8.500 8.500 0 0 1 9.500 4 8.500 8.500 0 1 0 20 14.500z",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.5 2",
  shuffle: "M3 7h3.500c4.500 0 6.500 10 11 10H21M18 14l3 3-3 3M3 17h3.500c1.600 0 2.900-1.300 4-3M14 9.300C15 7.900 16.100 7 17.500 7H21M18 4l3 3-3 3",
  video: "M3 6h12v12H3zM15 10.500l6-3.500v10l-6-3.500",
  dj: "M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3zM5.500 11a6.500 6.500 0 0 0 13 0M12 17.500V21",
  volume: "M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4 4 0 0 1 0 6M18 6.500a7.500 7.500 0 0 1 0 11",
  mute: "M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5",
  close: "M6 6l12 12M18 6 6 18",
  down: "M5 9l7 7 7-7",
  back: "M15 5l-7 7 7 7",
  chevron: "M9 5l7 7-7 7",
  heart: "M12 20.500S3.500 15.600 3.500 9.500A4.500 4.500 0 0 1 12 7.400a4.500 4.500 0 0 1 8.500 2.100c0 6.100-8.500 11-8.500 11z",
} as const;
const SOLID = {
  play: "M7 4.500v15a.8.8 0 0 0 1.200.7l12-7.500a.8.8 0 0 0 0-1.400l-12-7.500A.8.8 0 0 0 7 4.500z",
  pause: "M6.500 4h4v16h-4zM13.500 4h4v16h-4z",
  next: "M5 4.800v14.400a.6.6 0 0 0 1 .5l9.500-7.200v6.500h3V5h-3v6.500L6 4.300a.6.6 0 0 0-1 .5z",
  prev: "M19 4.800v14.400a.6.6 0 0 1-1 .5l-9.500-7.200v6.500h-3V5h3v6.500L18 4.300a.6.6 0 0 1 1 .5z",
  heartFull: D.heart,
} as const;
export type IconName = keyof typeof D | keyof typeof SOLID;

export default function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  const solid = name in SOLID;
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill={solid ? "currentColor" : "none"}
      stroke={solid ? "none" : "currentColor"} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d={solid ? SOLID[name as keyof typeof SOLID] : D[name as keyof typeof D]} />
    </svg>
  );
}
