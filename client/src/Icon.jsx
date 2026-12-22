const paths = {
  dashboard: 'M3 3h7v10H3z M14 3h7v6h-7z M3 17h7v4H3z M14 13h7v8h-7z',
  incidents: 'M12 3 2 21h20L12 3Z M12 10v4m0 3v.2',
  audit: 'M5 3h10l4 4v14H5z M14 3v5h5 M9 12h6m-6 4h4',
  users: 'M15 21v-2a5 5 0 0 0-5-5H8a5 5 0 0 0-5 5v2 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z M17 4a4 4 0 0 1 0 7m1 4q4 1 4 6',
  pulse: 'M2 12h5l3-9 4 18 3-9h5',
  logout: 'M10 3H4v18h6 M9 12h12m-5-5 5 5-5 5',
  moon: 'M20.5 15A9 9 0 0 1 9 3.5 9 9 0 1 0 20.5 15Z',
  sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  plus: 'M12 4v16M4 12h16',
  layers: 'M2 7l10-5 10 5-10 5Z M2 12l10 5 10-5 M2 17l10 5 10-5',
  check: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Z M8 12l3 3 5-6',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Z M12 7v5l3 2',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  back: 'M20 12H4m6-6-6 6 6 6',
  copy: 'M8 8h12v13H8z M4 16V3h12',
  edit: 'M4 16 17 3l4 4L8 20l-5 1z M14 6l4 4',
  database: 'M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0v12a8 3 0 1 0 16 0V6 M4 12a8 3 0 1 0 16 0',
  refresh: 'M20 10a8 8 0 1 0-1 7 M20 4v6h-6',
}

export default function Icon({ name }) {
  return <svg aria-hidden="true" className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>
}
