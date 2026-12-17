import type { SVGProps } from 'react';

/** Stroke icons on a 20px grid. Kept in one place so the visual weight stays consistent. */
const paths = {
  plus: 'M10 4v12M4 10h12',
  search: 'M9 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM13.5 13.5 17 17',
  doc: 'M5 3h7l3 3v11H5zM12 3v3h3M7.5 10h5M7.5 13h5',
  trash: 'M4 6h12M8 6V4h4v2M6 6l1 11h6l1-11',
  pencil: 'M4 16l1-4 8-8 3 3-8 8zM11 6l3 3',
  history: 'M3.5 10a6.5 6.5 0 1 0 2-4.7M3 3v3.5h3.5M10 6.5V10l2.5 1.5',
  download: 'M10 3v9M6 8.5l4 4 4-4M4 16h12',
  close: 'M5 5l10 10M15 5 5 15',
  check: 'M4.5 10.5l3.5 3.5 7.5-8',
  undo: 'M7 5 3.5 8.5 7 12M4 8.5h7.5a4.5 4.5 0 0 1 0 9H9',
  redo: 'M13 5l3.5 3.5L13 12M16 8.5H8.5a4.5 4.5 0 0 0 0 9H11',
  cursor: 'M5 3l10 6-4.5 1.5L8.5 15z',
  square: 'M4 5h12v10H4z',
  circle: 'M10 16a6 6 0 1 0 0-12 6 6 0 0 0 0 12z',
  arrow: 'M4 16 16 4M9 4h7v7',
  line: 'M4 16 16 4',
  text: 'M4 5h12M10 5v11M7.5 16h5',
  blur: 'M4 4h3v3H4zM8.5 4h3v3h-3zM13 4h3v3h-3zM4 8.5h3v3H4zM13 8.5h3v3h-3zM4 13h3v3H4zM8.5 13h3v3h-3zM13 13h3v3h-3z',
  crop: 'M6 2v12h12M2 6h12v12',
  image: 'M3 4h14v12H3zM3 13l4-4 3 3 2-2 5 5M13 8.5a1 1 0 1 0 0-.01',
  table: 'M3 4h14v12H3zM3 8h14M3 12h14M8 4v12',
  code: 'M7 6l-4 4 4 4M13 6l4 4-4 4',
  quote: 'M5 6h4v4H6.5L5 14M11 6h4v4h-2.5L11 14',
  list: 'M8 5h9M8 10h9M8 15h9M4 5h.01M4 10h.01M4 15h.01',
  listOrdered: 'M8 5h9M8 10h9M8 15h9M3.5 4l1-.5V7M3.5 9.5h1.5l-1.5 2h1.5',
  tasks: 'M3 5l1.5 1.5L7 4M3 13l1.5 1.5L7 12M10 5.5h7M10 13.5h7',
  divider: 'M3 10h14',
  h1: 'M3 5v10M9 5v10M3 10h6M13 8l2-1.5V15',
  h2: 'M3 5v10M9 5v10M3 10h6M12.5 8a1.75 1.75 0 1 1 3 1.5L12.5 15h4',
  h3: 'M3 5v10M9 5v10M3 10h6M12.5 6.5h3.5l-2 3a2.2 2.2 0 1 1-1.5 4',
  bold: 'M6 4h5a3 3 0 0 1 0 6H6zM6 10h6a3 3 0 0 1 0 6H6z',
  italic: 'M12 4H8.5M11.5 16H8M11 4 9 16',
  strike:
    'M4 10h12M13 6.5C12.5 5 11.3 4.5 10 4.5 8 4.5 7 5.6 7 7M7 13.5c.5 1.5 1.7 2 3 2 2 0 3-1 3-2.5',
  link: 'M8.5 11.5l3-3M9 6l1.5-1.5a3 3 0 0 1 4.2 4.2L13 10.5M11 14l-1.5 1.5a3 3 0 0 1-4.2-4.2L7 9.5',
  more: 'M5 10h.01M10 10h.01M15 10h.01',
  sidebar: 'M3 4h14v12H3zM8 4v12',
  save: 'M4 4h10l2 2v10H4zM7 4v4h6V4M7 16v-5h6v5',
  restore: 'M3.5 10a6.5 6.5 0 1 0 2-4.7M3 3v3.5h3.5',
  eye: 'M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10zM10 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  alert: 'M10 3 2 17h16zM10 8v4M10 14.5h.01',
  cloudOff: 'M3 3l14 14M7 7a4 4 0 0 0-1.5 7.7H14M10 6a4.5 4.5 0 0 1 6.3 5.3',
  refresh: 'M16 4v4h-4M4 16v-4h4M15.5 8A6 6 0 0 0 5 6.5M4.5 12A6 6 0 0 0 15 13.5',
  rowAbove: 'M3 9h14v8H3zM10 2v5M7.5 4.5h5',
  rowBelow: 'M3 3h14v8H3zM10 13v5M7.5 15.5h5',
  colLeft: 'M9 3h8v14H9zM2 10h5M4.5 7.5v5',
  colRight: 'M3 3h8v14H3zM13 10h5M15.5 7.5v5',
  rowDelete: 'M3 7h14v6H3zM8 8.5l4 3M12 8.5l-4 3',
  colDelete: 'M7 3h6v14H7zM8.5 8l3 4M11.5 8l-3 4',
  chevronDown: 'M6 8l4 4 4-4',
  external: 'M8 4H4v12h12v-4M11 3h6v6M17 3l-8 8',
  sparkle: 'M10 3v4M10 13v4M3 10h4M13 10h4',
} as const;

export type IconName = keyof typeof paths;

export function Icon({
  name,
  size = 16,
  ...rest
}: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      <path d={paths[name]} />
    </svg>
  );
}
