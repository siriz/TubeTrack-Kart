// Small original icons, drawn as SVG so they stay sharp at every size.

const svg = (body, box = 24) => `<svg viewBox="0 0 ${box} ${box}" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  coin: svg('<circle cx="12" cy="12" r="10" fill="#f09a00"/><circle cx="12" cy="12" r="8" fill="#ffc933"/><path d="M7.5 12.6 12 8l4.500 4.600v3L12 11l-4.500 4.600z" fill="#b86a00"/>'),
  turbo: svg('<path d="M13.500 1.500 4 13.500h6L8.500 22.500 20 9.500h-7z" fill="#ffd21f" stroke="#ff7a00" stroke-width="1.400" stroke-linejoin="round"/>'),
  magnet: svg('<path d="M4 3h5v9a3 3 0 0 0 6 0V3h5v9a8 8 0 0 1-16 0z" fill="#ff3b5c"/><path d="M4 3h5v4H4zM15 3h5v4h-5z" fill="#eef2fa"/>'),
  shield: svg('<path d="M12 1.800 20.500 5v6.500c0 5-3.500 8.800-8.500 10.700-5-1.900-8.500-5.700-8.500-10.700V5z" fill="#35c0ff"/><path d="M12 4.300v15.300c-3.700-1.600-6.200-4.400-6.200-8.200V6.600z" fill="#b8ecff"/>'),
  rocket: svg('<path d="M12 1.500c3.600 2.600 5 6 5 9.800l-1.500 5.200h-7L7 11.300c0-3.800 1.400-7.200 5-9.800z" fill="#f5f7fc"/><path d="M12 1.500c1.900 1.400 3.200 3 4 4.800H8c.800-1.800 2.100-3.400 4-4.800zM7 11.500 3.500 17l4.600-1zM17 11.500l3.500 5.500-4.600-1z" fill="#ff3b5c"/><circle cx="12" cy="10.200" r="2.100" fill="#35c0ff"/><path d="M9.800 17.500h4.400L12 22.800z" fill="#ffb300"/>'),
  star: svg('<path d="m12 1.800 3.100 6.700 7.300.9-5.400 5 1.400 7.200L12 18l-6.400 3.600L7 14.400l-5.400-5 7.300-.9z" fill="currentColor"/>'),
  check: svg('<path d="m4.500 12.500 5 5L20 6.500" fill="none" stroke="currentColor" stroke-width="3.400" stroke-linecap="round" stroke-linejoin="round"/>'),
  bend: svg('<path d="M4 21V13a6 6 0 0 1 6-6h4V2.500l7.500 6.800L14 16v-4.500h-4a1.800 1.800 0 0 0-1.800 1.800V21z" fill="currentColor"/>'),
  file: svg('<path d="M5 2h9l5 5v15H5z" fill="none" stroke="currentColor" stroke-width="1.900" stroke-linejoin="round"/><path d="m10 10.500 5.500 3.500-5.500 3.500z" fill="currentColor"/>'),
  link: svg('<path d="M10 14a4.500 4.500 0 0 0 6.400 0l3.300-3.300a4.500 4.500 0 0 0-6.400-6.400L12 5.600M14 10a4.500 4.500 0 0 0-6.400 0l-3.300 3.300a4.500 4.500 0 0 0 6.400 6.400l1.300-1.300" fill="none" stroke="currentColor" stroke-width="2.100" stroke-linecap="round"/>'),
  search: svg('<circle cx="10.500" cy="10.500" r="6.500" fill="none" stroke="currentColor" stroke-width="2.200"/><path d="m15.500 15.500 6 6" stroke="currentColor" stroke-width="2.400" stroke-linecap="round"/>'),
  wheel: svg('<circle cx="12" cy="12" r="9.200" fill="none" stroke="#1b1240" stroke-width="4"/><circle cx="12" cy="12" r="9.200" fill="none" stroke="#5d6a9a" stroke-width="1.600"/><path d="M3.500 11h17M12 12v8.500" stroke="#1b1240" stroke-width="3.400"/><circle cx="12" cy="12" r="3.200" fill="#ff2f4b" stroke="#1b1240" stroke-width="1.400"/>'),
  drift: svg('<path d="M2 19c7 1 13-3 15-11" fill="none" stroke="#1b1240" stroke-width="5" stroke-linecap="round"/><path d="M2 19c7 1 13-3 15-11" fill="none" stroke="#ff8a1c" stroke-width="2.400" stroke-linecap="round"/><path d="m17.500 1.500 4.500 7.500-8.500-1z" fill="#ff8a1c" stroke="#1b1240" stroke-width="1.500" stroke-linejoin="round"/><path d="m5 8 1.200 2.800L9 12l-2.800 1.200L5 16l-1.200-2.800L1 12l2.800-1.200z" fill="#35c0ff" stroke="#1b1240" stroke-width="1.100" stroke-linejoin="round"/>'),
  box: svg('<rect x="2.500" y="2.500" width="19" height="19" rx="4.500" fill="#8b5cff" stroke="#1b1240" stroke-width="1.800"/><path d="M8.700 9.200c0-4.400 6.800-4.300 6.800-.2 0 2.700-3.300 2.600-3.300 5.200" fill="none" stroke="#fff" stroke-width="2.700" stroke-linecap="round"/><circle cx="12.200" cy="17.800" r="1.600" fill="#fff"/>'),
  brake: svg('<path d="M7.500 2h9L22 7.500v9L16.500 22h-9L2 16.500v-9z" fill="#ff2f4b" stroke="#1b1240" stroke-width="1.800" stroke-linejoin="round"/><path d="M7 12h10" stroke="#fff" stroke-width="3.400" stroke-linecap="round"/>'),
  lock: svg('<path d="M7.500 10V7.500a4.500 4.500 0 0 1 9 0V10" fill="none" stroke="currentColor" stroke-width="2.600"/><rect x="4" y="10" width="16" height="11.500" rx="3" fill="currentColor"/>'),
  eye: svg('<path d="M1.500 12C6 4.500 18 4.500 22.500 12 18 19.500 6 19.500 1.500 12z" fill="#fff" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="currentColor"/>'),
  globe: svg('<circle cx="12" cy="12" r="9.500" fill="none" stroke="currentColor" stroke-width="2"/><path d="M2.500 12h19M12 2.500c6 5 6 14 0 19-6-5-6-14 0-19z" fill="none" stroke="currentColor" stroke-width="2"/>'),
  kart: svg('<path d="M3 15.500 5 11h6l2-3.500h4L15.500 11l6 1.500v4H3z" fill="#ff2f4b" stroke="#1b1240" stroke-width="1.600" stroke-linejoin="round"/><circle cx="12" cy="6" r="3.300" fill="#ffd21f" stroke="#1b1240" stroke-width="1.600"/><circle cx="6.500" cy="17.500" r="3.300" fill="#fff" stroke="#1b1240" stroke-width="2.400"/><circle cx="18" cy="17.500" r="3.300" fill="#fff" stroke="#1b1240" stroke-width="2.400"/>'),
};
