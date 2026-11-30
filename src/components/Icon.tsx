export type IconName =
  | 'dashboard'
  | 'cashier'
  | 'inbox'
  | 'package'
  | 'layers'
  | 'chart'
  | 'barcode'
  | 'camera'
  | 'search'
  | 'plus'
  | 'minus'
  | 'trash'
  | 'check'
  | 'alert'
  | 'wifi'
  | 'wifiOff'
  | 'logout'
  | 'printer'
  | 'edit'
  | 'history'
  | 'close';

interface IconProps {
  name: IconName;
  className?: string;
}

const PATHS: Record<IconName, string> = {
  dashboard: 'M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z',
  cashier: 'M4 6h16v12H4V6zm2 2v8h12V8H6zm2 2h3v2H8v-2zm5 0h3v2h-3v-2zm-5 3h8v2H8v-2z',
  inbox: 'M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm0 11h-4l-2 3h-2l-2-3H5V5h14v9z',
  package: 'M12 2L3 7v10l9 5 9-5V7l-9-5zm0 2.3L18.6 8 12 11.7 5.4 8 12 4.3zM5 9.6l6 3.3v6.5l-6-3.3V9.6zm8 9.8v-6.5l6-3.3v6.5l-6 3.3z',
  layers: 'M12 2L2 7l10 5 10-5-10-5zm0 8.5L4.5 7 12 3.5 19.5 7 12 10.5zM2 12l10 5 10-5-2.1-1.1L12 14.9 4.1 10.9 2 12zm0 5l10 5 10-5-2.1-1.1L12 19.9 4.1 15.9 2 17z',
  chart: 'M4 20h16v2H2V4h2v16zm4-4h2v-5H8v5zm4 0h2V7h-2v9zm4 0h2v-7h-2v7z',
  barcode: 'M2 6h2v12H2V6zm3 0h1v12H5V6zm3 0h2v12H8V6zm3 0h1v12h-1V6zm2 0h3v12h-3V6zm4 0h1v12h-1V6zm2 0h3v12h-3V6z',
  camera: 'M9 3L7.2 5H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3.2L15 3H9zm3 14a5 5 0 1 1 0-10 5 5 0 0 1 0 10zm0-2a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  search: 'M10 2a8 8 0 1 0 5.3 14l4.3 4.3 1.4-1.4-4.3-4.3A8 8 0 0 0 10 2zm0 2a6 6 0 1 1 0 12 6 6 0 0 1 0-12z',
  plus: 'M11 4h2v7h7v2h-7v7h-2v-7H4v-2h7V4z',
  minus: 'M4 11h16v2H4v-2z',
  trash: 'M6 7h12v13a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V7zm3-4h6l1 2h4v2H4V5h4l1-2z',
  check: 'M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2z',
  alert: 'M12 2L1 21h22L12 2zm1 15h-2v-2h2v2zm0-4h-2V9h2v4z',
  wifi: 'M12 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm-4.9-2.1l1.4 1.4a5 5 0 0 1 7 0l1.4-1.4a7 7 0 0 0-9.8 0zm-3.5-3.5l1.4 1.4a10 10 0 0 1 14 0l1.4-1.4a12 12 0 0 0-16.8 0z',
  wifiOff: 'M2 4.3L3.4 2.9 21.1 20.6 19.7 22l-3.4-3.4A7 7 0 0 0 7.1 16l1.4-1.4a5 5 0 0 1 5.8-.7l-2.1-2.1a10 10 0 0 0-7.2 2l-1.4-1.4A12 12 0 0 1 10.7 10L2 4.3zM12 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  logout: 'M16 17v-3H9v-4h7V7l5 5-5 5M14 2a2 2 0 0 1 2 2v2h-2V4H5v16h9v-2h2v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9z',
  printer: 'M6 3h12v4H6V3zm12 6H6a3 3 0 0 0-3 3v5h3v4h12v-4h3v-5a3 3 0 0 0-3-3zm-2 10H8v-5h8v5zm2-6a1 1 0 1 1 0-2 1 1 0 0 1 0 2z',
  edit: 'M3 17.25V21h3.75L17.8 9.94l-3.75-3.75L3 17.25zM20.7 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z',
  history: 'M13 3a9 9 0 0 0-9 9H1l4 4 4-4H6a7 7 0 1 1 2.05 4.95l-1.42 1.42A9 9 0 1 0 13 3zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12z',
  close: 'M18.3 5.7L12 12l6.3 6.3-1.4 1.4L10.6 13.4 4.3 19.7 2.9 18.3 9.2 12 2.9 5.7 4.3 4.3l6.3 6.3 6.3-6.3 1.4 1.4z',
};

export function Icon({ name, className = 'w-5 h-5' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
