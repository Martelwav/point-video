'use strict';
// Retour plateau : temps restant en très gros, heure, message de la régie
const $ = id => document.getElementById(id);

function tickClock() {
  const d = new Date();
  $('clock').textContent = [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0')).join(':');
}
setInterval(tickClock, 250);
tickClock();

window.api.onCmd(m => {
  if (m.type !== 'stage') return;
  const live = !!m.live;
  $('onair').classList.toggle('live', live);
  $('name').textContent = m.showName === false ? '' : (m.name || '');
  const r = $('remain');
  r.textContent = m.remain || '--:--';
  r.className = live ? (m.cls || '') : 'idle';
  $('state').textContent = m.state || '';
  const msg = $('msg');
  if (msg.textContent !== (m.message || '')) msg.textContent = m.message || '';
  msg.classList.toggle('flash', !!m.flash && !!m.message);
});
