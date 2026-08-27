// Ícones SVG desenhados à mão (16x16, traço de 1.8) para manter consistência
// visual sem depender de assets externos.

const PATHS = {
  check: '<path d="M13.2 4.6 6.6 11.4 2.8 7.6" />',
  x: '<path d="M4.2 4.2 11.8 11.8M11.8 4.2 4.2 11.8" />',
  running: '<circle cx="8" cy="8" r="5.4" stroke-dasharray="5.5 4" />',
  clock: '<circle cx="8" cy="8" r="5.8" /><path d="M8 4.6V8.2l2.6 1.6" />',
  stop: '<circle cx="8" cy="8" r="5.8" /><path d="M4.2 11.8 11.8 4.2" />',
  alert: '<path d="M8 2.4 14 12.9H2z" /><path d="M8 6.6v2.9M8 11.5v.1" />',
  skip: '<circle cx="8" cy="8" r="5.8" /><path d="M6.4 6.2 9.6 8l-3.2 1.8z" fill="currentColor" stroke="none" />',
  star: '<path d="M8 1.7 9.95 5.65 14.3 6.3l-3.15 3.05.75 4.3L8 11.6l-3.9 2.05.75-4.3L1.7 6.3l4.35-.65z" />',
  refresh: '<path d="M13.6 8a5.6 5.6 0 1 1-1.75-4.05" /><path d="M13.9 2.2v3.6h-3.6" />',
  search: '<circle cx="7.1" cy="7.1" r="4.6" /><path d="M10.5 10.5 14 14" />',
  gear: '<circle cx="8" cy="8" r="2.7" /><circle cx="8" cy="8" r="6.1" stroke-dasharray="1.6 2.3" />',
  external: '<path d="M8.4 2.6H2.9v10.5h10.5V7.6" /><path d="M13.4 2.6H9.9M13.4 2.6v3.5M13.4 2.6 7.7 8.3" />',
  branch: '<circle cx="4.2" cy="3.6" r="1.9" /><circle cx="4.2" cy="12.4" r="1.9" /><circle cx="11.8" cy="3.6" r="1.9" /><path d="M4.2 5.5v5M11.8 5.5v1a3 3 0 0 1-3 3H5.4" />',
  repo: '<path d="M3 3.4A1.9 1.9 0 0 1 4.9 1.5h8.1v9.9H4.9A1.9 1.9 0 0 0 3 13.3z" /><path d="M13 11.4v3.1H4.9a1.9 1.9 0 1 1 0-3.8" />',
  square: '<rect x="4.4" y="4.4" width="7.2" height="7.2" rx="1.6" />',
  bell: '<path d="M4.2 11.2V7.4a3.8 3.8 0 0 1 7.6 0v3.8z" /><path d="M2.8 11.2h10.4M6.6 13.4h2.8" />',
  filter: '<path d="M2.4 3.4h11.2L9.4 8.4v4.6l-2.8 1.4V8.4z" />',
  chevron: '<path d="M5.5 3.5 10.5 8l-5 4.5" />',
  play: '<path d="M5.4 3.4 12.4 8l-7 4.6z" />',
};

export function icon(name, cls = '') {
  const body = PATHS[name] || PATHS.square;
  return `<svg class="icon ${cls}" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
