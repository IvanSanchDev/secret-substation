// The About box: version, developer, and the patch notes from PATCH_NOTES.md.
import { h, fill } from '../dom.js';
import { VERSION } from '../version.js';
import { parsePatchNotes } from '../patchnotes.js';

function renderNotes(sections) {
  if (!sections.length) return h('p', { class: 'note' }, 'No patch notes yet.');
  return sections.map((section) => h('section', { class: 'notes-version' },
    h('h4', {}, `Version ${section.version}`),
    section.groups.map((group) => [
      group.heading && h('p', { class: 'notes-heading' }, group.heading),
      group.items.length > 0 && h('ul', {}, group.items.map((item) => h('li', {}, item))),
    ])));
}

async function loadNotes(box) {
  try {
    const res = await fetch('PATCH_NOTES.md', { cache: 'no-cache' });
    if (!res.ok) throw new Error(String(res.status));
    fill(box, renderNotes(parsePatchNotes(await res.text())));
  } catch {
    fill(box, h('p', { class: 'note error' }, 'The patch notes could not be loaded.'));
  }
}

export function openAbout() {
  const notes = h('div', { class: 'notes', tabindex: '0', 'aria-labelledby': 'notes-title' },
    h('p', { class: 'note' }, 'Loading the patch notes...'));
  const close = h('button', { type: 'button', class: 'btn', onclick: () => dialog.close() }, 'Close');
  const dialog = h('dialog', { class: 'about', 'aria-labelledby': 'about-title' },
    h('div', { class: 'about-head' },
      h('div', { class: 'about-titles' },
        h('h2', { id: 'about-title' }, `Secret Substation ${VERSION}`),
        h('p', { class: 'tagline' }, 'Secret Santa for the transmission group')),
      h('img', { class: 'about-icon', src: 'assets/icon.svg', alt: '', width: 64, height: 64 })),
    h('div', { class: 'about-body' },
      h('div', { class: 'developer' },
        h('img', { src: 'assets/manyhats-logo-christmas-small.svg', alt: 'ManyHats Studios logo', width: 44, height: 44 }),
        h('div', {},
          h('span', { class: 'dev-label' }, 'Developer'),
          h('span', { class: 'dev-name' }, 'ManyHats Studios'))),
      h('h3', { id: 'notes-title' }, 'Patch notes'),
      notes),
    h('div', { class: 'about-foot' }, close));
  dialog.addEventListener('close', () => dialog.remove());
  // A click on the dimmed backdrop (outside the box) closes it too.
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  document.body.append(dialog);
  dialog.showModal();
  close.focus();
  loadNotes(notes);
}
