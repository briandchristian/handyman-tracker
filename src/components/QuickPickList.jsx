/**
 * Saved quick pick rows. Drag a row onto the top half of another to place it
 * above that line, or the bottom half to place it below. Buttons on the row
 * stay clicks. The name-order dropdown is separate from this list.
 *
 * On a phone the part name fills the card and wraps on word boundaries.
 * SKU, price, and paid stay whole. Add to line and Remove quick pick stack
 * under the name, each as wide as the card, and their text wraps inside that
 * width. From the md breakpoint, actions can sit beside the name when both fit.
 * Pass `{ label, actions }` from the row render, or a fragment whose first
 * child is the name and whose remaining children are the buttons.
 */
import { Children, Fragment, isValidElement, useRef, useState } from 'react';

function dropPlace(event) {
  const rect = event.currentTarget.getBoundingClientRect();
  const y = typeof event.clientY === 'number' ? event.clientY : 0;
  if (!rect.height) return y < 0 ? 'above' : 'below';
  return y < rect.top + rect.height / 2 ? 'above' : 'below';
}

function isSlotObject(content) {
  return Boolean(
    content
    && typeof content === 'object'
    && !isValidElement(content)
    && (
      Object.prototype.hasOwnProperty.call(content, 'label')
      || Object.prototype.hasOwnProperty.call(content, 'actions')
    )
  );
}

function hasActions(actions) {
  if (actions == null || actions === false) return false;
  if (Array.isArray(actions)) return actions.length > 0;
  return true;
}

function pickMoney(value) {
  if (value == null || value === '') return '';
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '';
  return `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Description wraps on words. SKU, price, and paid each stay on one line. */
export function QuickPickName({ pick, children }) {
  const description = String(pick?.description || '').trim();
  const sku = String(pick?.sku || '').trim();
  const price = pickMoney(pick?.price);
  const paid = pickMoney(pick?.paid);
  const title = description || sku;
  const meta = [
    description && sku ? sku : '',
    price,
    paid ? `paid ${paid}` : '',
  ].filter(Boolean);

  return (
    <span data-quick-pick-name className="block min-w-0">
      {title ? (
        <span data-quick-pick-title className="block whitespace-normal break-normal">{title}</span>
      ) : null}
      {meta.length ? (
        <span data-quick-pick-meta className="mt-1 flex min-w-0 flex-wrap gap-x-2 gap-y-1">
          {meta.map((part) => (
            <span key={part} className="whitespace-nowrap">{part}</span>
          ))}
        </span>
      ) : null}
      {children}
    </span>
  );
}

function rowContent(content) {
  if (isSlotObject(content)) {
    return { label: content.label ?? null, actions: content.actions ?? null };
  }
  if (isValidElement(content) && content.type === Fragment) {
    const parts = Children.toArray(content.props.children).filter((part) => part != null && part !== false);
    return {
      label: parts[0] ?? null,
      actions: parts.length > 1 ? parts.slice(1) : null,
    };
  }
  return { label: content ?? null, actions: null };
}

export default function QuickPickList({ picks, onMove, className = '', itemClassName, label = 'Quick picks', children }) {
  const draggingId = useRef('');
  const [over, setOver] = useState(null);
  const rows = Array.isArray(picks) ? picks : [];
  if (!rows.length) return null;

  return (
    <ul aria-label={label} className={`w-full min-w-0 space-y-2 ${className}`.trim()}>
      {rows.map((pick) => {
        const id = String(pick._id);
        const tone = itemClassName?.(pick) || 'border-emerald-200 bg-white';
        const edge = over?.id === id
          ? (over.place === 'above' ? 'border-t-4 border-t-emerald-600' : 'border-b-4 border-b-emerald-600')
          : '';
        const { label: rowLabel, actions } = rowContent(children(pick));
        return (
          <li
            key={id}
            draggable
            onDragStart={(event) => {
              if (event.target.closest && event.target.closest('button, input, label, a, select')) {
                event.preventDefault();
                return;
              }
              draggingId.current = id;
              if (event.dataTransfer) {
                event.dataTransfer.setData('text/plain', id);
                event.dataTransfer.effectAllowed = 'move';
              }
            }}
            onDragOver={(event) => {
              event.preventDefault();
              if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
              const place = dropPlace(event);
              setOver((current) => (current?.id === id && current.place === place ? current : { id, place }));
            }}
            onDragLeave={() => setOver((current) => (current?.id === id ? null : current))}
            onDrop={(event) => {
              event.preventDefault();
              const fromId = (event.dataTransfer && event.dataTransfer.getData('text/plain')) || draggingId.current;
              const place = dropPlace(event);
              setOver(null);
              draggingId.current = '';
              if (fromId) onMove(fromId, id, place);
            }}
            onDragEnd={() => {
              draggingId.current = '';
              setOver(null);
            }}
            className={`flex w-full min-w-0 max-w-full cursor-grab flex-col items-stretch gap-3 rounded-2xl border px-3 py-3 text-sm leading-relaxed text-slate-800 shadow-md md:flex-row md:flex-wrap md:items-start md:justify-between ${tone} ${edge}`}
          >
            <div data-quick-pick-label className="w-full min-w-0 whitespace-normal break-normal text-left md:w-auto md:min-w-[12rem] md:flex-1 md:basis-[16rem]">
              {rowLabel}
            </div>
            {hasActions(actions) ? (
              <div data-quick-pick-actions className="flex w-full min-w-0 flex-col items-stretch gap-2 md:w-auto md:max-w-full md:shrink-0 md:flex-row md:flex-wrap md:items-center md:justify-end [&_button]:h-auto [&_button]:w-full [&_button]:max-w-full [&_button]:min-h-11 [&_button]:whitespace-normal md:[&_button]:h-9 md:[&_button]:w-auto md:[&_button]:min-h-9 md:[&_button]:whitespace-nowrap">
                {actions}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
