// Buttons that work the same wherever they appear: open a sample krater, copy, outside links, page links.
import { copyText, showToast } from './popups';
import { state } from './state';

export function bindKraterLinks({ mainEl, navigate }) {
  mainEl.querySelectorAll('[data-open-krater]').forEach(el => {
    el.addEventListener('click', () => {
      if (state.route !== 'krater') state.kraterPrevRoute = state.route;
      state.activeKraterId = el.dataset.openKrater;
      state.kraterPreviewState = 'live';
      state.kraterTab = 'history';
      navigate('krater');
    });
  });
}

export function bindCopyAndExternal({ mainEl }) {
  mainEl.querySelectorAll('[data-copy]').forEach(btn => {
    btn.addEventListener('click', () => {
      copyText(btn.dataset.copy, btn.dataset.copyLabel);
    });
  });
  mainEl.querySelectorAll('[data-external]').forEach(el => {
    el.addEventListener('click', () => {
      showToast(`${el.dataset.external} opens externally when live.`);
    });
  });
}

export function bindPageLinks({ mainEl, navigate }) {
  mainEl.querySelectorAll('[data-nav]').forEach(el => {
    el.addEventListener('click', () => navigate(el.dataset.nav));
  });
}
