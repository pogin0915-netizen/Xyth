import type { ReactNode } from 'react';

const icon = (children: ReactNode, filled = false) =>
  function Icon() {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true" fill={filled ? 'currentColor' : 'none'}
        stroke={filled ? 'none' : 'currentColor'} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        {children}
      </svg>
    );
  };

export const Play = icon(<path d="M8 5.6v12.8a.8.8 0 0 0 1.2.7l10-6.4a.8.8 0 0 0 0-1.4l-10-6.4a.8.8 0 0 0-1.2.7Z" />, true);
export const Pause = icon(<><rect x="7" y="5" width="3.6" height="14" rx="1" /><rect x="13.4" y="5" width="3.6" height="14" rx="1" /></>, true);
export const Next = icon(<><path d="M5 6.5v11a.7.7 0 0 0 1.1.6l8-5.5a.7.7 0 0 0 0-1.2l-8-5.5a.7.7 0 0 0-1.1.6Z" /><rect x="16.5" y="6" width="2.2" height="12" rx=".8" /></>, true);
export const Previous = icon(<><path d="M19 6.5v11a.7.7 0 0 1-1.1.6l-8-5.5a.7.7 0 0 1 0-1.2l8-5.5a.7.7 0 0 1 1.1.6Z" /><rect x="5.3" y="6" width="2.2" height="12" rx=".8" /></>, true);
export const Shuffle = icon(<><path d="M3 7h3.5c5 0 6 10 11 10H20" /><path d="M3 17h3.5c1.8 0 3-1.3 4-3M13.5 10c1-1.7 2.2-3 4-3H20" /><path d="m17.5 4.5 2.8 2.5-2.8 2.5M17.5 14.5l2.8 2.5-2.8 2.5" /></>);
export const Repeat = icon(<><path d="M17 3.5 20 6.5l-3 3" /><path d="M4 11.5v-1a4 4 0 0 1 4-4h12M7 20.5l-3-3 3-3" /><path d="M20 12.5v1a4 4 0 0 1-4 4H4" /></>);
export const Volume = icon(<><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4Z" /><path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" /></>);
export const Muted = icon(<><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4Z" /><path d="m16 9.5 5 5M21 9.5l-5 5" /></>);
export const Lyrics = icon(<path d="M4 6h16M4 10.5h11M4 15h14M4 19.5h7" />);
export const Picture = icon(<><rect x="3.5" y="3.5" width="17" height="17" rx="2.5" /><circle cx="9" cy="9" r="1.6" /><path d="m4 18 5-5 3.5 3.5L16 13l4.5 4.5" /></>);
export const AddFile = icon(<><path d="M9 18V5l11-2v7" /><circle cx="6" cy="18" r="3" /><path d="M17.5 14v7M14 17.500h7" /></>);
export const AddFolder = icon(<><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4l2 2.5h9A1.5 1.5 0 0 1 21 9v8.500a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 17.500Z" /><path d="M12 10.500v5M9.500 13h5" /></>);
export const Queue = icon(<><path d="M4 6h16M4 11h16M4 16h8" /><path d="m16 14.500 5 3-5 3Z" /></>);
export const Settings = icon(<><path d="M4 7h9M18 7h2M4 17h2M11 17h9" /><circle cx="15.500" cy="7" r="2.200" /><circle cx="8.500" cy="17" r="2.200" /></>);
export const Close = icon(<path d="M6 6l12 12M18 6 6 18" />);
export const Minimize = icon(<path d="M6 12h12" />);
export const Maximize = icon(<rect x="6" y="6" width="12" height="12" rx="1" />);
export const Back = icon(<path d="m14.500 5-7 7 7 7" />);
export const Plus = icon(<path d="M12 6v12M6 12h12" />);
export const Minus = icon(<path d="M6 12h12" />);
