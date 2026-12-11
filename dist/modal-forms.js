// Keep the original controls and form intact so validation and submit handlers
// continue to use the same elements.
function applyModalFormLayout(dialog) {
  const form = dialog.querySelector(':scope > form');
  if (!form || form.matches('#proposalEditor, .proposal-scroll-form, [method="dialog"], .modal-form-layout')) return;
  const footer = Array.from(form.children).findLast(child =>
    child.matches('.actions, .modal-actions, .contract-editor-footer, .proposal-modal-footer, .catalog-actions') &&
    child.querySelector('button[type="submit"]')
  );
  if (!footer) return;

  const header = form.firstElementChild?.matches('.contract-editor-header, .proposal-modal-head, h2')
    ? form.firstElementChild : null;
  const feedback = form.lastElementChild?.matches('[role="alert"]') ? form.lastElementChild : null;
  if (feedback) footer.prepend(feedback);
  const body = document.createElement('div');
  body.className = 'modal-form-body';
  form.insertBefore(body, footer);
  for (const node of Array.from(form.childNodes)) {
    if (node !== header && node !== footer && node !== body) body.append(node);
  }
  form.classList.add('modal-form-layout');
  footer.classList.add('modal-form-actions');
}
