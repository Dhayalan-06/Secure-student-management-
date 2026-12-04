import { Children, Fragment, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './select.css';

const textOf = (node) => Children.toArray(node).filter((part) => typeof part === 'string' || typeof part === 'number').join('');

function collectOptions(children, out = []) {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    if (child.type === Fragment) collectOptions(child.props.children, out);
    else if (child.type === 'option') {
      const label = textOf(child.props.children);
      out.push({ value: String(child.props.value ?? label), label, disabled: Boolean(child.props.disabled) });
    }
  });
  return out;
}

const noop = () => {};

export default function Select({
  value, onChange, children, name, id, className = '', disabled = false, required = false, compact = false,
  'aria-label': ariaLabel, 'aria-invalid': ariaInvalid, 'aria-describedby': ariaDescribedBy, onFocus, onBlur,
}) {
  const options = useMemo(() => collectOptions(children), [children]);
  const current = String(value ?? '');
  const selectedIndex = options.findIndex((option) => option.value === current);
  const selected = options[selectedIndex];
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const typeahead = useRef({ text: '', timer: 0 });
  const uid = useId();
  const listId = `${uid}-list`;
  const optionId = (index) => `${uid}-opt-${index}`;

  const close = useCallback((refocus = true) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }, []);

  const openMenu = () => {
    if (disabled) return;
    setActive(selectedIndex >= 0 ? selectedIndex : options.findIndex((option) => !option.disabled));
    setOpen(true);
  };

  const choose = (index) => {
    const option = options[index];
    if (!option || option.disabled) return;
    onChange?.({ target: { value: option.value, name } });
    close();
  };

  const move = (from, step) => {
    if (!options.length) return -1;
    let next = from;
    for (let i = 0; i < options.length; i += 1) {
      next = (next + step + options.length) % options.length;
      if (!options[next].disabled) return next;
    }
    return from;
  };

  useLayoutEffect(() => {
    if (!open) return undefined;
    const place = (event) => {
      if (event?.target instanceof Node && menuRef.current?.contains(event.target)) return;
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - 14;
      const above = rect.top - 14;
      const flip = below < 200 && above > below;
      const width = Math.min(Math.max(rect.width, 200), window.innerWidth - 16);
      setPos({
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
        width,
        maxHeight: Math.max(140, Math.min(340, flip ? above : below)),
        ...(flip ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }),
        flip,
      });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (triggerRef.current?.contains(event.target) || menuRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  useEffect(() => {
    const menu = menuRef.current;
    const item = open && menu && active >= 0 ? menu.querySelector(`[data-index="${active}"]`) : null;
    if (!item) return;
    const bottom = item.offsetTop + item.offsetHeight;
    if (item.offsetTop < menu.scrollTop + 4) menu.scrollTop = Math.max(0, item.offsetTop - 4);
    else if (bottom > menu.scrollTop + menu.clientHeight - 4) menu.scrollTop = bottom - menu.clientHeight + 4;
  }, [open, active, pos]);

  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
  useEffect(() => () => window.clearTimeout(typeahead.current.timer), []);

  const onKeyDown = (event) => {
    const { key } = event;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) { event.preventDefault(); openMenu(); }
      return;
    }
    if (key === 'Escape') { event.preventDefault(); close(); }
    else if (key === 'Tab') setOpen(false);
    else if (key === 'ArrowDown') { event.preventDefault(); setActive((i) => move(i, 1)); }
    else if (key === 'ArrowUp') { event.preventDefault(); setActive((i) => move(i, -1)); }
    else if (key === 'Home') { event.preventDefault(); setActive(move(-1, 1)); }
    else if (key === 'End') { event.preventDefault(); setActive(move(0, -1)); }
    else if (key === 'Enter' || key === ' ') { event.preventDefault(); choose(active); }
    else if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const state = typeahead.current;
      window.clearTimeout(state.timer);
      state.text += key.toLowerCase();
      state.timer = window.setTimeout(() => { state.text = ''; }, 600);
      const hit = options.findIndex((option) => !option.disabled && option.label.toLowerCase().startsWith(state.text));
      if (hit >= 0) setActive(hit);
    }
  };

  const showPlaceholder = !selected || selected.value === '';

  return (
    <div className={`sel${compact ? ' sel--compact' : ''}${className ? ` ${className}` : ''}`}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        className={`sel-trigger${open ? ' is-open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
        value={current}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        aria-required={required || undefined}
        disabled={disabled}
        onClick={() => (open ? close(false) : openMenu())}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
        onBlur={onBlur}
      >
        <span className={`sel-value${showPlaceholder ? ' is-placeholder' : ''}`}>{selected?.label ?? ''}</span>
        <svg className="sel-chevron" aria-hidden="true" viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m3 4.5 3 3 3-3" /></svg>
      </button>
      <input
        className="sel-native"
        tabIndex={-1}
        aria-hidden="true"
        name={name}
        value={current}
        required={required}
        disabled={disabled}
        onChange={noop}
        onFocus={() => triggerRef.current?.focus()}
      />
      {open && pos && createPortal(
        <ul
          ref={menuRef}
          id={listId}
          role="listbox"
          aria-label={ariaLabel}
          className={`sel-menu${pos.flip ? ' is-flipped' : ''}`}
          style={{ left: pos.left, width: pos.width, maxHeight: pos.maxHeight, top: pos.top, bottom: pos.bottom }}
          onMouseDown={(event) => event.preventDefault()}
        >
          {options.map((option, index) => (
            <li
              key={`${option.value}-${index}`}
              id={optionId(index)}
              data-index={index}
              data-value={option.value}
              role="option"
              aria-selected={index === selectedIndex}
              aria-disabled={option.disabled || undefined}
              className={`sel-option${index === active ? ' is-active' : ''}${index === selectedIndex ? ' is-selected' : ''}${option.value === '' ? ' is-placeholder' : ''}`}
              onMouseEnter={() => !option.disabled && setActive(index)}
              onClick={() => choose(index)}
            >
              <span className="sel-option-label">{option.label}</span>
              {index === selectedIndex && (
                <svg className="sel-check" aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m3.5 8.5 3 3 6-7" /></svg>
              )}
            </li>
          ))}
        </ul>,
        document.body,
      )}
    </div>
  );
}
