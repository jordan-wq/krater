// Anything a person can type must go through esc() before it reaches a template.
import { state } from './state';

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Launch form values, ready to place in HTML.
export const escapedLaunch = () => Object.fromEntries(
  Object.entries(state.launch).map(([k, v]) => [k, typeof v === 'string' ? esc(v) : v])
);
