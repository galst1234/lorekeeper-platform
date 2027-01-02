import type { PinIconData } from "./pin-icons";

export function escapeSvgAttribute(value: unknown): string {
  return String(value).replace(/[&<>"']/g, (character) => {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[character] ?? character;
  });
}

export function pinIconSvg(data: PinIconData): string {
  const renderNodes = (nodes: PinIconData["node"]): string =>
    nodes
      .map(([tag, attributes, children]) => {
        const serialized = Object.entries(attributes)
          .filter(([name]) => name !== "key")
          .map(
            ([name, value]) =>
              `${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}="${escapeSvgAttribute(value)}"`
          )
          .join(" ");
        return `<${tag} ${serialized}>${children ? renderNodes(children) : ""}</${tag}>`;
      })
      .join("");
  return `<svg x="5" y="5" width="18" height="18" viewBox="0 0 ${data.width ?? data.size ?? 24} ${data.height ?? data.size ?? 24}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${renderNodes(data.node)}</svg>`;
}
