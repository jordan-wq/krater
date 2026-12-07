// Changes only what differs. Prices arrive every few seconds: replacing whole cards would lose a click that is half done,
// a text selection or the focus.
function sync(from, to) {
  if (from.nodeType !== to.nodeType || from.nodeName !== to.nodeName) {
    from.replaceWith(to);
    return;
  }
  if (from.nodeType !== 1) {
    if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue;
    return;
  }
  for (const { name } of [...from.attributes]) if (!to.hasAttribute(name)) from.removeAttribute(name);
  for (const { name, value } of [...to.attributes]) if (from.getAttribute(name) !== value) from.setAttribute(name, value);
  children(from, to);
}

function children(from, to) {
  const old = [...from.childNodes];
  const next = [...to.childNodes];
  next.forEach((node, i) => (old[i] ? sync(old[i], node) : from.append(node)));
  old.slice(next.length).forEach((node) => node.remove());
}

/** Makes the contents of `el` equal to `html`. */
export function patch(el, html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  children(el, template.content);
}
