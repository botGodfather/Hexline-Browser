// Controls the popup and the settings page share: on/off switches (<button role="switch">) and number steppers.

/** Shows a switch as on or off. */
export function setSwitch(el: HTMLElement, on: boolean): void {
  el.setAttribute('aria-checked', String(on));
}

export const switchOn = (el: HTMLElement): boolean => el.getAttribute('aria-checked') === 'true';

/** Flips the switch when pressed (click, Enter or Space: it is a real button) and reports the new state. */
export function onSwitch(el: HTMLElement, cb: (on: boolean) => void | Promise<void>): void {
  el.addEventListener('click', () => {
    const on = !switchOn(el);
    setSwitch(el, on);
    void cb(on);
  });
}

/** The value one press of − (dir −1) or + (dir 1) gives: the previous or next multiple of `step`, within min–max. */
export function stepTo(value: number, dir: -1 | 1, o: { min: number; max: number; step: number }): number {
  const next = dir < 0 ? Math.ceil(value / o.step) * o.step - o.step : Math.floor(value / o.step) * o.step + o.step;
  return Math.min(o.max, Math.max(o.min, next));
}

export interface StepperOptions { min: number; max: number; step: number; onChange: (value: number) => void | Promise<void> }

/** A − [value] + stepper over an <input>: the buttons move to the previous or next multiple of `step`, typing a number
 *  works too; anything outside min–max is pulled back in, anything not a number puts the old value back. */
export function stepper(dec: HTMLButtonElement, input: HTMLInputElement, inc: HTMLButtonElement, o: StepperOptions): (value: number) => void {
  let value = o.min;
  const clamp = (v: number) => Math.min(o.max, Math.max(o.min, Math.round(v)));
  const show = (v: number) => {
    value = v;
    if (document.activeElement !== input) input.value = String(v);
    dec.disabled = v <= o.min;
    inc.disabled = v >= o.max;
  };
  const commit = (v: number) => {
    const next = clamp(v);
    input.value = String(next);
    if (next === value) { show(next); return; }
    show(next);
    void o.onChange(next);
  };
  dec.addEventListener('click', () => commit(stepTo(value, -1, o)));
  inc.addEventListener('click', () => commit(stepTo(value, 1, o)));
  input.addEventListener('change', () => {
    const raw = input.value.trim();
    const n = Number(raw);
    if (raw === '' || !Number.isFinite(n)) { input.value = String(value); return; }
    commit(n);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp') { e.preventDefault(); inc.click(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); dec.click(); }
  });
  return show;
}
