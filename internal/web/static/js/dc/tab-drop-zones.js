import { el } from "@dc/dom";
import { ensureOk, postJSON } from "@dc/http";
import { layoutForDrop, zoneAt } from "@dc/terminal-layout";

const ZONES = ["left", "right", "top", "bottom"];
const PLACE = { left: "left of", right: "right of", top: "above", bottom: "below" };

const sel = (id) => CSS.escape(id);

// rowOf is the strip row of one terminal, a split's member rows included.
const rowOf = (strip, id) => strip.querySelector(
  `.terminal-tab[data-tab-id="${sel(id)}"]:not(.terminal-tab-split), .terminal-tab-member[data-tab-id="${sel(id)}"]`,
);

// layoutOf reads a terminal's group out of the strip: the members in order
// with their column indices, which is all the group route needs.
export function layoutOf(strip, id) {
  const row = rowOf(strip, id);
  if (!row) return null;
  const group = row.dataset.tabGroup || "";
  const split = group ? strip.querySelector(`.terminal-tab-split[data-tab-id="${sel(group)}"]`) : null;
  if (!split) return { group: "", members: [id], cols: [0] };
  return {
    group,
    members: (split.dataset.tabMembers || "").split(" ").filter(Boolean),
    cols: (split.dataset.tabMemberCols || "").split(" ").filter(Boolean).map(Number),
  };
}

// placeTab puts one terminal beside, above or below another and answers the
// split view's address. A terminal that stands in another split leaves it
// first: the group route would otherwise merge the two groups.
export async function placeTab(strip, draggedId, targetId, zone) {
  const dragged = layoutOf(strip, draggedId);
  const target = layoutOf(strip, targetId);
  if (!dragged || !target) throw new Error("That terminal is gone.");
  const layout = layoutForDrop(target, draggedId, targetId, zone);
  if (!layout) return "";
  if (dragged.group && dragged.group !== target.group) {
    await ensureOk(await postJSON("/terminal-tabs/ungroup", { ids: [draggedId] }), "Could not take the terminal out of its split view.");
  }
  const response = await postJSON("/terminal-tabs/group", layout);
  await ensureOk(response, "Could not create the split view.");
  const data = await response.json();
  return data.url ? `${data.url}?focus=${encodeURIComponent(draggedId)}` : "";
}

// The drop zones of a terminal tab dragged out of the strip: four edge zones
// over the open terminal, or over each pane of an open split, and the one the
// pointer is in shows the half it would take with a hint naming both
// terminals. The middle is no zone, a drop there does nothing. The strip's
// RowDrag feeds it through lift, hover and take.
export class TabDropZones {
  constructor(strip) {
    this.strip = strip;
    this.targets = [];
    this.hit = null;
  }

  name(id) {
    return rowOf(this.strip, id)?.dataset.tabName || "terminal";
  }

  pageTargets() {
    const panes = Array.from(document.querySelectorAll(".attach-split-pane[data-pane-id]"));
    if (panes.length) return panes.map((box) => ({ id: box.dataset.paneId, box }));
    const single = document.querySelector("terminal-attach#terminal");
    const box = single?.closest(".attach-stage");
    return box ? [{ id: single.getAttribute("terminal-id") || "", box }] : [];
  }

  lift(row, pointerType) {
    this.clear();
    if (pointerType === "touch" || window.matchMedia("(pointer: coarse)").matches) return;
    if (row.dataset.tabKind === "split" || !row.dataset.tabId) return;
    this.dragged = row.dataset.tabId;
    this.targets = this.pageTargets()
      .filter((target) => target.id && target.id !== this.dragged && target.box.getClientRects().length)
      .map((target) => {
        const zones = Object.fromEntries(ZONES.map((zone) => [zone, el("div", { class: "terminal-drop-zone", dataset: { zone } }, el("span", { class: "terminal-drop-hint" }))]));
        const node = el("div", { class: "terminal-drop-target", dataset: { terminalDropTarget: target.id } }, ...Object.values(zones));
        document.body.append(node);
        return { ...target, node, zones };
      });
  }

  // hover answers whether the pointer is over a terminal the drop would go to,
  // a zone or its middle.
  hover(x, y) {
    this.hit = null;
    let over = false;
    for (const target of this.targets) {
      const rect = target.box.getBoundingClientRect();
      Object.assign(target.node.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
      const inside = x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
      const zone = inside ? zoneAt(rect, x, y) : null;
      over ||= inside;
      if (zone) this.hit = { draggedId: this.dragged, targetId: target.id, zone };
      for (const [name, node] of Object.entries(target.zones)) {
        const active = name === zone;
        node.classList.toggle("active", active);
        node.firstChild.textContent = active ? `Open ${this.name(this.dragged)} ${PLACE[name]} ${this.name(target.id)}` : "";
      }
    }
    return over;
  }

  take() {
    return this.hit;
  }

  clear() {
    for (const target of this.targets) target.node.remove();
    this.targets = [];
    this.hit = null;
    this.dragged = "";
  }
}
