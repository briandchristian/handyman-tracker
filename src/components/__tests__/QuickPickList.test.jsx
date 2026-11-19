/**
 * Quick pick rows on a phone.
 * The part name fills the card and wraps on word boundaries.
 * SKU, price, and paid stay whole, each on its own token.
 * Add to line and Remove quick pick stack under the name, each as wide as the card,
 * so neither button hangs off the screen. Button text wraps inside that width.
 * From the md breakpoint the actions may sit beside the name when both fit.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import QuickPickList, { QuickPickName } from '../QuickPickList';

const pick = {
  _id: 'qp1',
  description: 'Door contact sensor for the side entry',
  sku: 'DC-1',
};

function renderList(children) {
  return render(
    <QuickPickList picks={[pick]} onMove={() => {}}>
      {children}
    </QuickPickList>
  );
}

describe('QuickPickList layout', () => {
  test('gives the part name the full card width and keeps actions underneath', () => {
    renderList(() => ({
      label: 'Door contact sensor for the side entry · DC-1 · $32.50 · paid $13.92',
      actions: (
        <>
          <button type="button">Add to line</button>
          <button type="button">Remove quick pick</button>
        </>
      ),
    }));

    const row = screen.getByRole('listitem');
    const label = row.querySelector('[data-quick-pick-label]');
    const actions = row.querySelector('[data-quick-pick-actions]');

    expect(row.className).toMatch(/flex-col/);
    expect(row.className).toMatch(/w-full/);
    expect(row.className).not.toMatch(/(^|\s)items-center(\s|$)/);

    expect(label).toHaveTextContent('Door contact sensor for the side entry');
    expect(label.className).toMatch(/w-full/);
    expect(label.className).toMatch(/whitespace-normal/);
    expect(label.className).toMatch(/break-normal/);
    expect(label.className).not.toMatch(/break-words/);
    expect(label.className).not.toMatch(/break-all/);

    expect(actions).toContainElement(screen.getByRole('button', { name: 'Add to line' }));
    expect(actions).toContainElement(screen.getByRole('button', { name: 'Remove quick pick' }));
    expect(label).not.toContainElement(screen.getByRole('button', { name: 'Add to line' }));
    expect(actions.className).toMatch(/flex-col/);
    expect(actions.className).toMatch(/w-full/);
    expect(actions.className).toMatch(/\[&_button\]:w-full/);
    expect(actions.className).toMatch(/\[&_button\]:whitespace-normal/);
    expect(actions.className).toMatch(/md:flex-row/);
    expect(actions.className).not.toMatch(/absolute/);
  });

  test('lays out a label and buttons passed as row children the same way', () => {
    renderList(() => (
      <>
        <span>Door contact sensor for the side entry</span>
        <button type="button">Add to line</button>
      </>
    ));

    const row = screen.getByRole('listitem');
    const label = row.querySelector('[data-quick-pick-label]');
    const actions = row.querySelector('[data-quick-pick-actions]');

    expect(label).toHaveTextContent('Door contact sensor for the side entry');
    expect(label.className).toMatch(/w-full/);
    expect(label.className).toMatch(/break-normal/);
    expect(actions).toContainElement(screen.getByRole('button', { name: 'Add to line' }));
    expect(actions.className).toMatch(/flex-col/);
    expect(actions.className).toMatch(/\[&_button\]:w-full/);
  });

  test('keeps the description on word boundaries and the price in one piece', () => {
    render(
      <QuickPickName
        pick={{
          description: 'Door contact sensor for the side entry',
          sku: 'DC-1',
          price: 32.5,
          paid: 13.92,
        }}
      />
    );

    const title = screen.getByText('Door contact sensor for the side entry');
    const sku = screen.getByText('DC-1');
    const price = screen.getByText('$32.50');
    const paid = screen.getByText('paid $13.92');

    expect(title.className).toMatch(/break-normal/);
    expect(title.className).toMatch(/whitespace-normal/);
    expect(title.className).not.toMatch(/break-all/);
    expect(sku.className).toMatch(/whitespace-nowrap/);
    expect(price.className).toMatch(/whitespace-nowrap/);
    expect(paid.className).toMatch(/whitespace-nowrap/);
    expect(title).not.toHaveTextContent('$32.50');
    expect(title).not.toHaveTextContent('DC-1');
  });

  test('omits the action row when a quick pick has no buttons', () => {
    const { unmount } = renderList(() => ({ label: 'Door contact sensor for the side entry' }));
    expect(screen.getByRole('listitem').querySelector('[data-quick-pick-actions]')).toBeNull();
    unmount();

    renderList(() => ({ label: 'Door contact sensor for the side entry', actions: false }));
    expect(screen.getByRole('listitem').querySelector('[data-quick-pick-label]')).toHaveTextContent('Door contact sensor');
    expect(screen.getByRole('listitem').querySelector('[data-quick-pick-actions]')).toBeNull();
  });

  test('keeps a single name on its own row when no buttons follow it', () => {
    renderList(() => <>Door contact sensor for the side entry</>);

    const row = screen.getByRole('listitem');
    expect(row.querySelector('[data-quick-pick-label]')).toHaveTextContent('Door contact sensor for the side entry');
    expect(row.querySelector('[data-quick-pick-actions]')).toBeNull();
  });

  test('still reorders when a row is dropped on another', () => {
    const onMove = jest.fn();
    render(
      <QuickPickList
        picks={[pick, { _id: 'qp2', description: 'Relay' }]}
        onMove={onMove}
      >
        {(item) => ({ label: item.description })}
      </QuickPickList>
    );

    const rows = screen.getAllByRole('listitem');
    const dataTransfer = {
      data: {},
      setData(type, value) { this.data[type] = value; },
      getData(type) { return this.data[type] || ''; },
    };
    rows[0].getBoundingClientRect = () => ({
      top: -40, left: 0, bottom: 0, right: 320, width: 320, height: 40, x: 0, y: -40, toJSON() { return {}; },
    });
    fireEvent.dragStart(rows[1], { dataTransfer });
    fireEvent.dragOver(rows[0], { dataTransfer, clientY: 0 });
    fireEvent.drop(rows[0], { dataTransfer, clientY: 0 });

    expect(onMove).toHaveBeenCalledWith('qp2', 'qp1', 'below');
  });
});
