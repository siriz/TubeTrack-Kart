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
};
