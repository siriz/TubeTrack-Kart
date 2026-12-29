// The window that says what is recorded about a visit, and turns it off or on.

import { lang, t } from '../ui/lang.js';
import { allow, isAllowed } from './visits.js';

export function openNotice() {
  const box = document.createElement('dialog');
  box.className = 'notice';
  box.setAttribute('aria-labelledby', 'notice-title');
  box.innerHTML = `
    <h2 id="notice-title">${t('privacy.label')}</h2>
    <p>${t('privacy.why')}</p>
    <label><input type="checkbox" role="switch" />${t('privacy.allow')}</label>
    <dl>${t('privacy.facts').map(([name, text]) => `<div><dt>${name}</dt><dd>${text}</dd></div>`).join('')}</dl>
    <p><a href="https://policies.google.com/technologies/partner-sites?hl=${lang()}" target="_blank" rel="noopener">${t('privacy.google')}</a></p>
    <form method="dialog"><button class="primary">${t('privacy.close')}</button></form>`;
  const choice = box.querySelector('input');
  choice.checked = isAllowed();
  choice.addEventListener('change', () => allow(choice.checked));
  box.addEventListener('click', (e) => { if (e.target === box) box.close(); }); // beside the window
  box.addEventListener('close', () => box.remove());
  document.body.append(box);
  box.showModal();
}
