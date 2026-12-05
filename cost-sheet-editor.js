import { translateFormula } from './cost-sheet-excel.js';

// The draft belongs to one stable Excel address, even when product rows are reordered.
export function createFormulaEditor({ get, cell, reason, write, notify }) {
  const workspace = get('workspace'), bar = get('formulaEntry'), address = get('cellAddress');
  const apply = get('applyFormula'), message = get('formulaMessage');
  let active = null, pending = false, original = null;
  function putMessage(text, error = false) {
    message.textContent = text;
    message.classList.toggle('error', error);
  }
  function clear() {
    active = original = null; pending = false;
    bar.value = ''; bar.disabled = true; apply.disabled = true; address.textContent = 'Cell'; putMessage('');
  }
  function sync() {
    if (!active || !cell(active)) { clear(); return; }
    address.textContent = active;
    const c = cell(active), blocked = reason(active);
    bar.disabled = Boolean(blocked);
    if (!pending) {
      original = c;
      bar.value = c.kind === 'formula' ? c.formula : c.kind === 'input' ? c.value : 'Rajkot wholesale';
      putMessage(blocked || '');
    }
    apply.disabled = !pending || Boolean(blocked);
  }
  const targets = ref => workspace.querySelectorAll('[data-address="' + ref + '"]');
  function highlight(ref, on) { if (ref) for (const el of targets(ref)) el.classList.toggle('cell-selected',on); }
  function select(ref) {
    if (!cell(ref)) return;
    highlight(active,false); active = ref; pending = false; sync(); highlight(ref,true);
  }
  function reset() { highlight(active,false); clear(); }
  function cancel() { pending=false; sync(); notify(); }
  function submit() {
    if (!pending) return true;
    try {
      if (reason(active)) throw new Error(reason(active));
      if (cell(active) !== original) throw new Error('Cell changed. Press Escape to load the latest value.');
      write(active,bar.value);
      pending=false; sync(); highlight(active,true); notify();
      return true;
    } catch(e) { putMessage(e.message,true); bar.focus({preventScroll:true}); return false; }
  }
  function change() {
    if (!active || !cell(active)) return;
    pending = true; apply.disabled = false; putMessage('Enter to apply · Esc to cancel'); notify();
  }
  function start(ref, text) {
    if (pending && active !== ref && !submit()) return;
    select(ref);
    if (bar.disabled) return;
    bar.focus({preventScroll:true});
    if (text == null) bar.select();
    else { bar.value=text; change(); bar.setSelectionRange(text.length,text.length); }
  }
  function insert(ref) {
    const start = bar.selectionStart ?? bar.value.length;
    const end = bar.selectionEnd ?? start;
    bar.setRangeText(ref,start,end,'end'); bar.focus({preventScroll:true}); change();
  }
  bar.oninput = change;
  apply.onclick = submit;
  bar.onkeydown = event => {
    if (event.key === 'Enter') { event.preventDefault(); submit(); }
    if (event.key === 'Escape') { event.preventDefault(); cancel(); }
  };
  workspace.addEventListener('pointerdown', event => {
    const hit = event.target.closest('[data-address], [data-pick-address]');
    const ref = hit?.dataset.address || hit?.dataset.pickAddress;
    if (!ref) return;
    if (pending && bar.value.trimStart().startsWith('=')) {
      event.preventDefault(); insert(ref); return;
    }
    if (pending && !submit()) { event.preventDefault(); return; }
    select(ref);
  });
  workspace.addEventListener('focusin', event => {
    const ref = event.target.closest('[data-address]')?.dataset.address;
    if (ref && active !== ref && (!pending || submit())) select(ref);
  });
  workspace.addEventListener('keydown', event => {
    const el = event.target.closest('[data-address]');
    if (!el || event.ctrlKey || event.metaKey || event.altKey) return;
    const ref = el.dataset.address;
    if (event.key === 'F2' || event.key === 'Enter' || event.key==='=' ||
        (event.target.tagName !== 'INPUT' && /^[0-9.]$/.test(event.key))) {
      event.preventDefault(); start(ref,event.key.length === 1 ? event.key : null); return;
    }
    if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
    if (event.target.tagName === 'INPUT' && ['ArrowLeft','ArrowRight'].includes(event.key)) return;
    const td=el.closest('td'), row=td?.parentElement;
    if (!row) return;
    const next = event.key === 'ArrowLeft' ? td.previousElementSibling : event.key === 'ArrowRight' ? td.nextElementSibling :
      (event.key==='ArrowUp' ? row.previousElementSibling : row.nextElementSibling)?.cells[td.cellIndex];
    const target=next?.querySelector('[data-address]');
    if (target) { event.preventDefault(); select(target.dataset.address); target.focus(); }
  });
  workspace.addEventListener('copy', event => {
    const el=event.target.closest('[data-address]');
    if (!el || !event.clipboardData) return;
    if (el.tagName==='INPUT' && el.selectionStart!==el.selectionEnd) return;
    const ref=el.dataset.address, c=cell(ref);
    const text=c.kind==='formula' ? c.formula : c.kind==='input' ? c.value : el.textContent;
    event.clipboardData.setData('text/plain',text);
    if (c.kind==='formula') event.clipboardData.setData('application/x-vrcl-cell',JSON.stringify({ref,formula:text}));
    event.preventDefault();
  });
  workspace.addEventListener('paste', event => {
    const el=event.target.closest('[data-address]');
    if (!el || !event.clipboardData) return;
    const ref=el.dataset.address, raw=event.clipboardData.getData('text/plain').trim();
    if (!raw || (el.tagName==='INPUT' && !raw.startsWith('='))) return;
    event.preventDefault(); if (pending && !submit()) return;
    select(ref);
    if (reason(ref)) return;
    if (/[\t\n\r]/.test(raw)) { putMessage('Paste one cell or formula at a time.',true); return; }
    try {
      const custom=event.clipboardData.getData('application/x-vrcl-cell');
      const from=custom ? JSON.parse(custom) : null;
      const value=from && from.formula===raw ? translateFormula(raw,from.ref,ref) : raw;
      start(ref,value); submit();
    } catch(e) { putMessage(e.message,true); }
  });
  clear();
  return { reset, sync, start, submit, get pending(){return pending;}, redraw(){sync();highlight(active,true);} };
}
