// One real launch: /launches/<address>. Its figures are drawn by ../../live/views.js.
import { state } from '../shared/state';

export function renderLaunchPageView() {
  return `<div data-live="launch" data-id="${state.activeLaunch}"></div>`;
}
