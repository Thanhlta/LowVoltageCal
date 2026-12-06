import { DistributionNode } from '../types/electrical';

export function findNodeById(
  root: DistributionNode,
  id: string
): DistributionNode | null {
  if (root.id === id) return root;
  for (const child of root.children) {
    const found = findNodeById(child, id);
    if (found) return found;
  }
  return null;
}

export function updateNodeById(
  root: DistributionNode,
  id: string,
  updater: (node: DistributionNode) => DistributionNode
): DistributionNode {
  if (root.id === id) {
    return updater(root);
  }
  return {
    ...root,
    children: root.children.map((child) => updateNodeById(child, id, updater)),
  };
}

export function addChildNode(
  root: DistributionNode,
  parentId: string,
  newChild: DistributionNode
): DistributionNode {
  if (root.id === parentId) {
    return {
      ...root,
      children: [...root.children, newChild],
    };
  }
  return {
    ...root,
    children: root.children.map((child) => addChildNode(child, parentId, newChild)),
  };
}

export function removeNodeById(
  root: DistributionNode,
  targetId: string
): DistributionNode {
  return {
    ...root,
    children: root.children
      .filter((child) => child.id !== targetId)
      .map((child) => removeNodeById(child, targetId)),
  };
}

export function duplicateNodeById(
  root: DistributionNode,
  targetId: string
): DistributionNode {
  const cloneWithNewIds = (node: DistributionNode): DistributionNode => {
    const suffix = Math.random().toString(36).slice(2, 6);
    return {
      ...node,
      id: `${node.id}-copy-${suffix}`,
      code: `${node.code}*`,
      name: `${node.name} (Bản sao)`,
      children: node.children.map(cloneWithNewIds),
    };
  };

  const nextChildren: DistributionNode[] = [];
  for (const child of root.children) {
    if (child.id === targetId) {
      nextChildren.push(child);
      nextChildren.push(cloneWithNewIds(child));
    } else {
      nextChildren.push(duplicateNodeById(child, targetId));
    }
  }
  return {
    ...root,
    children: nextChildren,
  };
}
