// The dialog box, the small message in the corner, and copying to the clipboard.

let modalRoot, modalTitle, modalBody, modalCloseBtn, toastRoot;
let toastTimer = null;

// Call once when the site starts. Returns the clean-up.
export function startPopups(listen) {
  modalRoot = document.getElementById('modal-root');
  modalTitle = document.getElementById('modal-title');
  modalBody = document.getElementById('modal-body');
  modalCloseBtn = document.getElementById('modal-close-btn');
  toastRoot = document.getElementById('toast-root');
  listen(modalCloseBtn, 'click', closeModal);
  listen(modalRoot, 'click', (e) => {
    if (e.target === modalRoot) closeModal();
  });
  listen(document, 'keydown', (e) => {
    if (e.key === 'Escape' && !modalRoot.classList.contains('hidden')) closeModal();
  });
  return () => clearTimeout(toastTimer);
}

export function openModal(title, bodyHTML) {
  modalTitle.textContent = title;
  modalBody.innerHTML = bodyHTML;
  modalRoot.classList.remove('hidden');
  modalRoot.classList.add('flex');
  modalCloseBtn.focus();
}

export function closeModal() {
  modalRoot.classList.add('hidden');
  modalRoot.classList.remove('flex');
}

export function showToast(msg) {
  toastRoot.textContent = msg;
  toastRoot.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastRoot.classList.add('hidden');
  }, 3200);
}

export function copyText(text, label) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => showToast(label || 'Copied.')).catch(() => fallbackCopy(text, label));
  } else {
    fallbackCopy(text, label);
  }
}

function fallbackCopy(text, label) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); showToast(label || 'Copied.'); } catch (e) { showToast('Copy unavailable.'); }
  document.body.removeChild(ta);
}
