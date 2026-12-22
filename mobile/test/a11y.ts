import { screen } from '@testing-library/react-native';

type Node = string | { props: Record<string, unknown>; children: Node[] | null } | null;

/** Names of the buttons a screen reader cannot reach: iOS reads an accessible element as one piece and skips what is inside. */
export function unreachableButtons(): string[] {
  const lost: string[] = [];
  const visit = (node: Node | Node[], inside: boolean): void => {
    if (Array.isArray(node)) { node.forEach((n) => visit(n, inside)); return; }
    if (node === null || typeof node === 'string') return;
    const { props, children } = node;
    if (inside && props.accessibilityRole === 'button') lost.push(String(props.accessibilityLabel ?? props.testID ?? '?'));
    visit(children ?? [], inside || props.accessible === true);
  };
  visit(screen.toJSON() as unknown as Node | Node[], false);
  return lost;
}
